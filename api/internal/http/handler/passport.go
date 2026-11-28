package handler

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// gestationDays is the expected length of pregnancy used for expected calving dates.
const gestationDays = 280

// pedigreeDepth limits the pedigree to the animal, its parents and grandparents.
const pedigreeDepth = 2

func (h *Handler) animalDetail(c *gin.Context) {
	a, ok := h.requireAnimal(c)
	if !ok {
		return
	}
	c.JSON(http.StatusOK, h.animalDTO(a))
}

// animalDTO is the full passport: the registry row plus identifiers, pedigree and state.
func (h *Handler) animalDTO(a model.Animal) gin.H {
	s := h.stateFor(a.ID)
	item := h.listItem(a)
	item["origin"] = a.Origin
	item["origin_country"] = a.OriginCountry
	item["foreign_id"] = a.ForeignID
	item["arrival_date"] = asDate(a.ArrivalDate)
	item["created_from"] = a.CreatedFrom

	identifiers, previousHolders := h.identifiersDTO(a.ID)
	item["identifiers"] = identifiers
	item["previous_holders"] = previousHolders
	item["pedigree"] = h.pedigreeNode(a, 0)
	item["state"] = gin.H{
		"group":         h.groupName(s.GroupID),
		"phys":          s.Phys,
		"lactation_no":  s.LactationNo,
		"dim":           s.DIM,
		"repro":         h.reproStateDTO(a.ID),
		"milk_withhold": h.milkWithholdDTO(s),
		"on_treatment":  h.onTreatment(s),
		"last_milk":     h.lastMilkDTO(a.ID),
	}

	var gaps []struct {
		Code   string
		Detail string
	}
	h.db.Table("animal_gaps").Select("code, detail").Where("animal_id = ?", a.ID).Scan(&gaps)
	gapItems := []gin.H{}
	for _, g := range gaps {
		gapItems = append(gapItems, gin.H{"code": g.Code, "text": g.Detail})
	}
	item["gaps"] = gapItems

	var childCount int64
	h.db.Model(&model.Animal{}).Where("dam_id = ?", a.ID).Count(&childCount)

	item["alarms"] = h.alarms(a.ID)
	item["disposal"] = h.disposalDTO(a.ID)
	item["source"] = nil
	item["offspring_count"] = childCount
	return item
}

// identifiersDTO lists all identifiers of the animal and, for each inventory number,
// the animals that carried the same number earlier.
func (h *Handler) identifiersDTO(animalID string) (identifiers, previousHolders []gin.H) {
	var rows []model.Identifier
	h.db.Where("animal_id = ?", animalID).Order("kind, valid_from").Find(&rows)

	identifiers = []gin.H{}
	previousHolders = []gin.H{}
	for _, i := range rows {
		identifiers = append(identifiers, gin.H{
			"kind":       i.Kind,
			"value":      i.Value,
			"valid_from": asDate(i.ValidFrom),
			"valid_to":   asDate(i.ValidTo),
			"note":       i.Note,
		})
		if i.Kind != identInventory || i.ValidFrom == nil {
			continue
		}

		var holders []struct {
			ID      string
			Name    *string
			ValidTo *time.Time
		}
		h.db.Raw(`SELECT DISTINCT a.id, a.name, x.valid_to
			FROM animals a JOIN animal_identifiers x ON x.animal_id = a.id
			WHERE x.kind = 'inventory' AND x.value = ? AND x.valid_to < ? AND a.id <> ?`,
			i.Value, *i.ValidFrom, animalID).Scan(&holders)
		for _, x := range holders {
			previousHolders = append(previousHolders, gin.H{
				"id":    x.ID,
				"name":  x.Name,
				"until": asDate(x.ValidTo),
			})
		}
	}
	return identifiers, previousHolders
}

func (h *Handler) pedigreeAnimal(a model.Animal) gin.H {
	date := h.businessDate()
	return gin.H{
		"id":         a.ID,
		"inv":        h.inventoryNumber(a.ID, date),
		"inzh":       nilIfEmpty(h.activeIdentifier(a.ID, identINZH, date)),
		"name":       a.Name,
		"birth_date": asDate(a.BirthDate),
		"breed":      h.breedName(a.BreedID),
	}
}

// pedigreeNode builds the dam line recursively; the sire is a bull from the catalogue.
func (h *Handler) pedigreeNode(a model.Animal, depth int) gin.H {
	node := gin.H{"animal": h.pedigreeAnimal(a), "bull": nil, "raw": nil, "dam": nil, "sire": nil}
	if depth >= pedigreeDepth {
		return node
	}

	if a.DamID != nil {
		var dam model.Animal
		if h.db.First(&dam, "id = ?", *a.DamID).Error == nil {
			node["dam"] = h.pedigreeNode(dam, depth+1)
		}
	}

	if a.SireBullID != nil {
		var b struct {
			ID       string
			Code     string
			Name     string
			BreedID  *string
			Supplier *string
			Country  *string
		}
		if h.db.Table("bulls").Where("id = ?", *a.SireBullID).Take(&b).Error == nil {
			node["sire"] = gin.H{
				"animal": nil,
				"bull": gin.H{
					"id":       b.ID,
					"code":     b.Code,
					"name":     b.Name,
					"breed":    h.breedName(b.BreedID),
					"supplier": b.Supplier,
					"country":  b.Country,
				},
				"raw":  nil,
				"dam":  nil,
				"sire": nil,
			}
		}
	}
	return node
}

// alarms lists positive leukosis tests.
func (h *Handler) alarms(animalID string) []gin.H {
	var rows []model.Event
	h.db.Where(`animal_id = ? AND type = 'vet_procedure' AND payload->>'result' = 'positive'
		AND deleted_at IS NULL`, animalID).Find(&rows)

	out := []gin.H{}
	for _, e := range rows {
		p := eventPayload(e)
		procedure := strings.ToLower(fmt.Sprint(p["procedure"]))
		if !strings.Contains(procedure, "лейк") && p["code"] != "leukosis" {
			continue
		}
		out = append(out, gin.H{
			"code": "leukosis_positive",
			"date": formatDate(e.EventDate),
			"text": "Положительный результат исследования на лейкоз",
		})
	}
	return out
}

func (h *Handler) disposalDTO(animalID string) any {
	var e model.Event
	err := h.db.Where("animal_id = ? AND type = 'disposal' AND deleted_at IS NULL", animalID).
		Order("event_date DESC").
		First(&e).Error
	if err != nil {
		return nil
	}
	p := eventPayload(e)
	return gin.H{
		"date":           formatDate(e.EventDate),
		"kind":           p["kind"],
		"reason":         p["reason"],
		"live_weight_kg": p["live_weight_kg"],
		"act_no":         p["act_no"],
	}
}

// reproStateDTO derives the reproductive state from the latest insemination and calving.
func (h *Handler) reproStateDTO(animalID string) any {
	today := h.businessDate()
	daysSince := func(t time.Time) int { return max(daysBetween(t, today), 0) }

	var latest model.Event
	inseminationErr := h.db.
		Where("animal_id = ? AND type = 'insemination' AND deleted_at IS NULL", animalID).
		Order("event_date DESC, created_at DESC").
		First(&latest).Error

	var latestCalving model.Event
	calvingErr := h.db.
		Where("animal_id = ? AND type = 'calving' AND deleted_at IS NULL", animalID).
		Order("event_date DESC, created_at DESC").
		First(&latestCalving).Error

	// A calving after the last insemination resets the cow to "open".
	if calvingErr == nil && (inseminationErr != nil || latestCalving.EventDate.After(latest.EventDate)) {
		return gin.H{
			"state":            "open",
			"since":            formatDate(latestCalving.EventDate),
			"days":             daysSince(latestCalving.EventDate),
			"expected_calving": nil,
			"attempts":         0,
			"consecutive_open": 0,
		}
	}
	if inseminationErr != nil {
		return nil
	}

	payload := eventPayload(latest)
	state := "inseminated"
	since := latest.EventDate
	if result := stringValue(payload["check_result"]); result == "pregnant" || result == "open" {
		state = result
		if check := parseDate(payload["check_date"]); check != nil {
			since = *check
		}
	}
	var expected any
	if state == "pregnant" {
		expected = formatDate(latest.EventDate.AddDate(0, 0, gestationDays))
	}

	// Attempts and the run of failed checks are counted over the year before the last insemination.
	var recent []model.Event
	h.db.Where("animal_id = ? AND type = 'insemination' AND event_date >= ? AND deleted_at IS NULL",
		animalID, latest.EventDate.AddDate(-1, 0, 0)).
		Order("event_date DESC, created_at DESC").
		Find(&recent)
	consecutiveOpen := 0
	for _, e := range recent {
		if stringValue(eventPayload(e)["check_result"]) != "open" {
			break
		}
		consecutiveOpen++
	}

	return gin.H{
		"state":            state,
		"since":            formatDate(since),
		"days":             daysSince(since),
		"expected_calving": expected,
		"attempts":         len(recent),
		"consecutive_open": consecutiveOpen,
	}
}

func (h *Handler) milkWithholdDTO(s model.AnimalState) any {
	if s.MilkWithholdUntil == nil || s.MilkWithholdUntil.Before(h.businessDate()) {
		return nil
	}
	return gin.H{
		"until":        formatDate(*s.MilkWithholdUntil),
		"drug":         s.MilkWithholdDrug,
		"diagnosis":    s.MilkWithholdDiagnosis,
		"treatment_id": s.MilkWithholdTreatmentID,
	}
}

func (h *Handler) lastMilkDTO(animalID string) any {
	var e model.Event
	err := h.db.Where("animal_id = ? AND type = 'milk_test' AND deleted_at IS NULL", animalID).
		Order("event_date DESC, created_at DESC").
		First(&e).Error
	if err != nil {
		return nil
	}
	p := eventPayload(e)
	return gin.H{"date": formatDate(e.EventDate), "kg": p["milk_kg"], "scc_k": p["scc_k"]}
}
