package handler

import (
	"strconv"

	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// listItems builds registry rows for many animals with a fixed number of queries
// (state, identifiers, gaps, alarms, groups, breeds) instead of seven or eight per animal.
// The rows are the same as listItem's; a 200-row page went from ~1600 queries to six.
func (h *Handler) listItems(animals []model.Animal) []gin.H {
	out := make([]gin.H, 0, len(animals))
	if len(animals) == 0 {
		return out
	}
	date := h.businessDate()
	ids := make([]string, len(animals))
	for i, a := range animals {
		ids[i] = a.ID
	}

	var states []model.AnimalState
	h.db.Where("animal_id IN ?", ids).Find(&states)
	stateBy := make(map[string]model.AnimalState, len(states))
	for _, s := range states {
		stateBy[s.AnimalID] = s
	}

	// newest first, as activeIdentifier / lastIdentifier order them
	var idents []model.Identifier
	h.db.Where("animal_id IN ? AND valid_from <= ?", ids, date).
		Order("animal_id, kind, valid_from DESC").Find(&idents)
	type pick struct{ active, last string }
	identBy := map[string]map[string]*pick{}
	for _, it := range idents {
		kinds := identBy[it.AnimalID]
		if kinds == nil {
			kinds = map[string]*pick{}
			identBy[it.AnimalID] = kinds
		}
		p := kinds[it.Kind]
		if p == nil {
			p = &pick{last: it.Value}
			kinds[it.Kind] = p
		}
		if p.active == "" && (it.ValidTo == nil || !it.ValidTo.Before(date)) {
			p.active = it.Value
		}
	}

	var gapRows []struct {
		AnimalID string
		N        int64
	}
	h.db.Table("animal_gaps").Select("animal_id, count(*) n").
		Where("animal_id IN ?", ids).Group("animal_id").Scan(&gapRows)
	gapsBy := make(map[string]int64, len(gapRows))
	for _, g := range gapRows {
		gapsBy[g.AnimalID] = g.N
	}

	var alarmIDs []string
	h.db.Model(&model.Event{}).Distinct("animal_id").
		Where(`animal_id IN ? AND type = 'vet_procedure' AND payload->>'result' = 'positive'
			AND payload->>'code' = 'leukosis' AND deleted_at IS NULL`, ids).
		Pluck("animal_id", &alarmIDs)
	alarmBy := make(map[string]bool, len(alarmIDs))
	for _, id := range alarmIDs {
		alarmBy[id] = true
	}

	names := func(table string) map[string]string {
		var rows []struct{ ID, Name string }
		h.db.Table(table).Select("id, name").Scan(&rows)
		m := make(map[string]string, len(rows))
		for _, r := range rows {
			m[r.ID] = r.Name
		}
		return m
	}
	groupBy, breedBy := names("groups"), names("breeds")
	nameOf := func(m map[string]string, id *string) any {
		if id == nil {
			return nil
		}
		return nilIfEmpty(m[*id])
	}

	for _, a := range animals {
		s, ok := stateBy[a.ID]
		if !ok {
			s = model.AnimalState{AnimalID: a.ID, Phys: "young"}
		}
		ident := func(kind string) string {
			p := identBy[a.ID][kind]
			if p == nil {
				return ""
			}
			if p.active == "" && a.Status != "in_herd" {
				return p.last
			}
			return p.active
		}
		var inv any
		if n, err := strconv.Atoi(ident(identInventory)); err == nil {
			inv = n
		}
		out = append(out, gin.H{
			"id":                  a.ID,
			"inv":                 inv,
			"inzh":                nilIfEmpty(ident(identINZH)),
			"name":                a.Name,
			"sex":                 a.Sex,
			"birth_date":          asDate(a.BirthDate),
			"breed":               nameOf(breedBy, a.BreedID),
			"group":               nameOf(groupBy, s.GroupID),
			"status":              a.Status,
			"phys":                s.Phys,
			"repro_days":          s.ReproDays,
			"lactation_no":        s.LactationNo,
			"dim":                 s.DIM,
			"last_milk_kg":        s.LastMilkKG,
			"milk_withhold_until": asDate(s.MilkWithholdUntil),
			"gaps_count":          gapsBy[a.ID],
			"has_alarm":           alarmBy[a.ID],
			"on_treatment":        s.TreatmentUntil != nil && !s.TreatmentUntil.Before(date),
		})
	}
	return out
}
