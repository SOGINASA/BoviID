package handler

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// Passport tabs: timeline, lactations, reproduction, health, offspring and change log.

var eventTitles = map[string]string{
	model.EventInsemination:   "Осеменение",
	model.EventPregnancyCheck: "Проверка стельности",
	model.EventCalving:        "Отёл",
	model.EventMilkTest:       "Контрольная дойка",
	model.EventTreatment:      "Лечение",
	model.EventMovement:       "Перемещение",
	model.EventDisposal:       "Выбытие",
}

// summaryFields are the payload keys joined into a one-line event summary.
var summaryFields = []string{
	"diagnosis", "drug", "procedure", "result", "reason", "to_group", "bull", "milk_kg",
}

func eventTitle(eventType string, p map[string]any) string {
	if eventType == model.EventVetProcedure {
		return fmt.Sprint(p["procedure"])
	}
	if title, ok := eventTitles[eventType]; ok {
		return title
	}
	return eventType
}

func eventSummary(eventType string, p map[string]any) string {
	var fields []string
	for _, key := range summaryFields {
		if v, ok := p[key]; ok && v != nil && fmt.Sprint(v) != "" {
			fields = append(fields, fmt.Sprint(v))
		}
	}
	if len(fields) == 0 {
		return eventTitle(eventType, p)
	}
	return strings.Join(fields, " · ")
}

// textOr returns the payload value as text, or fallback when it is absent.
func textOr(v any, fallback string) string {
	if v == nil {
		return fallback
	}
	return fmt.Sprint(v)
}

// author returns the name and role of the user who created a record.
func (h *Handler) author(userID any) model.User {
	var u model.User
	h.db.Select("full_name, role").First(&u, "id = ?", userID)
	return u
}

// eventsFor loads the animal from the path and its events of one type, newest first.
func (h *Handler) eventsFor(c *gin.Context, eventType string) (model.Animal, []model.Event, bool) {
	a, ok := h.requireAnimal(c)
	if !ok {
		return a, nil, false
	}
	var events []model.Event
	err := h.db.Where("animal_id = ? AND type = ? AND deleted_at IS NULL", a.ID, eventType).
		Order("event_date DESC, created_at DESC").
		Find(&events).Error
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить записи")
		return a, nil, false
	}
	return a, events, true
}

func (h *Handler) timeline(c *gin.Context) {
	a, ok := h.requireAnimal(c)
	if !ok {
		return
	}
	q := h.db.Where("animal_id = ? AND deleted_at IS NULL", a.ID)
	if types := strings.TrimSpace(c.Query("types")); types != "" {
		q = q.Where("type IN ?", strings.Split(types, ","))
	}
	var events []model.Event
	if q.Order("event_date DESC, created_at DESC").Find(&events).Error != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить историю животного")
		return
	}

	items := make([]gin.H, 0, len(events))
	for _, e := range events {
		p := eventPayload(e)
		actor := h.author(e.CreatedBy)
		items = append(items, gin.H{
			"id":         e.ID,
			"type":       e.Type,
			"date":       formatDate(e.EventDate),
			"title":      textOr(p["title"], eventTitle(e.Type, p)),
			"summary":    textOr(p["summary"], eventSummary(e.Type, p)),
			"actor":      nilIfEmpty(actor.FullName),
			"actor_role": nilIfEmpty(actor.Role),
			"source":     sourceDTO(e),
			"match":      coalesce(e.MatchConfidence, "exact"),
			"created_at": e.CreatedAt,
		})
	}
	c.JSON(http.StatusOK, items)
}

// eventList returns events of one type with their payload fields flattened.
func (h *Handler) eventList(eventType string) gin.HandlerFunc {
	return func(c *gin.Context) {
		_, events, ok := h.eventsFor(c, eventType)
		if !ok {
			return
		}
		out := make([]gin.H, 0, len(events))
		for _, e := range events {
			item := gin.H{"id": e.ID, "date": formatDate(e.EventDate), "source": sourceDTO(e)}
			for k, v := range eventPayload(e) {
				item[k] = v
			}
			out = append(out, item)
		}
		c.JSON(http.StatusOK, out)
	}
}

// lactations splits milk tests by calving dates; a lactation runs until the next calving.
func (h *Handler) lactations(c *gin.Context) {
	a, ok := h.requireAnimal(c)
	if !ok {
		return
	}
	var calvings, tests []model.Event
	h.db.Where("animal_id = ? AND type = 'calving' AND deleted_at IS NULL", a.ID).
		Order("event_date ASC").Find(&calvings)
	h.db.Where("animal_id = ? AND type = 'milk_test' AND deleted_at IS NULL", a.ID).
		Order("event_date ASC").Find(&tests)

	out := []gin.H{}
	for i, calving := range calvings {
		lactationNo := i + 1
		if v, err := strconv.Atoi(fmt.Sprint(eventPayload(calving)["lactation_no"])); err == nil && v > 0 {
			lactationNo = v
		}
		start := calving.EventDate
		var end *time.Time
		if i+1 < len(calvings) {
			next := calvings[i+1].EventDate
			end = &next
		}

		points := []gin.H{}
		var milkSum, peak float64
		var milkCount int
		for _, t := range tests {
			if t.EventDate.Before(start) || (end != nil && !t.EventDate.Before(*end)) {
				continue
			}
			p := eventPayload(t)
			suspect := p["suspect"] == true
			if kg, ok := number(p["milk_kg"]); ok && !suspect {
				milkSum += kg
				milkCount++
				peak = max(peak, kg)
			}
			points = append(points, gin.H{
				"date":        formatDate(t.EventDate),
				"dim":         daysBetween(start, t.EventDate),
				"milk_kg":     p["milk_kg"],
				"fat_pct":     p["fat_pct"],
				"protein_pct": p["protein_pct"],
				"scc_k":       p["scc_k"],
				"suspect":     suspect,
			})
		}

		stop := time.Now()
		if end != nil {
			stop = *end
		}
		var average any
		if milkCount > 0 {
			average = milkSum / float64(milkCount)
		}
		out = append(out, gin.H{
			"id":              calving.ID,
			"number":          lactationNo,
			"start_date":      formatDate(start),
			"end_date":        asDate(end),
			"days":            daysBetween(start, stop),
			"yield_305":       nil,
			"complete_305":    false,
			"peak_kg":         nilIfZero(peak),
			"avg_fat":         nil,
			"avg_protein":     nil,
			"tests":           points,
			"average_test_kg": average,
		})
	}
	c.JSON(http.StatusOK, out)
}

func (h *Handler) reproduction(c *gin.Context) {
	a, events, ok := h.eventsFor(c, model.EventInsemination)
	if !ok {
		return
	}
	inseminations := []gin.H{}
	for _, e := range events {
		p := eventPayload(e)
		bull, bullCode := p["bull"], p["bull_code"]
		if id := stringValue(p["bull_id"]); id != "" {
			var row struct {
				Name string
				Code string
			}
			h.db.Table("bulls").Select("name, code").Where("id = ?", id).Scan(&row)
			if row.Name != "" {
				bull = row.Name
			}
			if row.Code != "" {
				bullCode = row.Code
			}
		}
		inseminations = append(inseminations, gin.H{
			"id":             e.ID,
			"date":           formatDate(e.EventDate),
			"bull":           bull,
			"bull_code":      bullCode,
			"sexed":          p["sexed"],
			"technician":     p["technician"],
			"heat_detection": coalesce(stringValue(p["heat_detection"]), "observation"),
			"check_date":     p["check_date"],
			"check_result":   p["check_result"],
			"source":         sourceDTO(e),
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"inseminations": inseminations,
		"calvings":      h.calvingsDTO(a.ID),
	})
}

// calvingsDTO lists calvings of the animal, newest first.
func (h *Handler) calvingsDTO(animalID string) []gin.H {
	var calvings []model.Event
	h.db.Where("animal_id = ? AND type = 'calving' AND deleted_at IS NULL", animalID).
		Order("event_date DESC").Find(&calvings)
	out := make([]gin.H, 0, len(calvings))
	for _, e := range calvings {
		p := eventPayload(e)
		out = append(out, gin.H{
			"id":                e.ID,
			"date":              formatDate(e.EventDate),
			"lactation_no":      p["lactation_no"],
			"ease":              p["ease"],
			"twins":             p["twins"],
			"retained_placenta": p["retained_placenta"],
			"calves":            coalesceJSON(p["calves"], []any{}),
			"source":            sourceDTO(e),
		})
	}
	return out
}

func (h *Handler) health(c *gin.Context) {
	a, ok := h.requireAnimal(c)
	if !ok {
		return
	}
	var events []model.Event
	h.db.Where("animal_id = ? AND type IN ? AND deleted_at IS NULL",
		a.ID, []string{model.EventTreatment, model.EventVetProcedure}).
		Order("event_date DESC").
		Find(&events)

	treatments, procedures := []gin.H{}, []gin.H{}
	for _, e := range events {
		if e.Type == model.EventTreatment {
			treatments = append(treatments, treatmentDTO(e))
		} else {
			procedures = append(procedures, procedureDTO(e))
		}
	}
	c.JSON(http.StatusOK, gin.H{"treatments": treatments, "procedures": procedures})
}

func treatmentDTO(e model.Event) gin.H {
	p := eventPayload(e)
	return gin.H{
		"id":                   e.ID,
		"date":                 formatDate(e.EventDate),
		"diagnosis":            p["diagnosis"],
		"diagnosis_raw":        coalesceJSON(p["diagnosis_raw"], p["diagnosis"]),
		"category":             p["category"],
		"drug":                 p["drug"],
		"dose":                 p["dose"],
		"route":                p["route"],
		"course_days":          p["course_days"],
		"milk_withdrawal_days": p["milk_withdrawal_days"],
		"milk_ok_from":         asDate(parseDate(p["milk_ok_from"])),
		"vet":                  p["vet"],
		"match":                coalesce(e.MatchConfidence, "exact"),
		"source":               sourceDTO(e),
	}
}

func procedureDTO(e model.Event) gin.H {
	p := eventPayload(e)
	return gin.H{
		"id":        e.ID,
		"date":      formatDate(e.EventDate),
		"procedure": p["procedure"],
		"code":      p["code"],
		"kind":      p["kind"],
		"product":   p["product"],
		"batch_no":  p["batch_no"],
		"result":    p["result"],
		"source":    sourceDTO(e),
	}
}

func (h *Handler) offspring(c *gin.Context) {
	a, ok := h.requireAnimal(c)
	if !ok {
		return
	}
	var children []model.Animal
	h.db.Where("dam_id = ?", a.ID).Order("birth_date DESC").Find(&children)

	date := h.businessDate()
	out := []gin.H{}
	for _, x := range children {
		out = append(out, gin.H{
			"id":         x.ID,
			"inv":        h.inventoryNumber(x.ID, date),
			"name":       x.Name,
			"sex":        x.Sex,
			"birth_date": asDate(x.BirthDate),
			"status":     x.Status,
		})
	}
	c.JSON(http.StatusOK, out)
}

// animalChanges is the per-animal change log (last 300 records).
func (h *Handler) animalChanges(c *gin.Context) {
	a, ok := h.requireAnimal(c)
	if !ok {
		return
	}
	var events []model.Event
	h.db.Where("animal_id = ? AND deleted_at IS NULL", a.ID).
		Order("created_at DESC").Limit(300).Find(&events)

	out := []gin.H{}
	for _, e := range events {
		u := h.author(e.CreatedBy)
		out = append(out, gin.H{
			"id":       e.ID,
			"at":       e.CreatedAt,
			"has_time": e.Source == "manual",
			"who":      u.FullName,
			"who_role": u.Role,
			"what":     eventSummary(e.Type, eventPayload(e)),
			"source":   sourceDTO(e),
			"kind":     "event",
		})
	}
	c.JSON(http.StatusOK, out)
}
