package handler

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// Identifier kinds stored in animal_identifiers.
const (
	identInventory = "inventory"
	identINZH      = "inzh"
)

// activeIdentifier returns the identifier of the given kind valid on date at, or "".
func (h *Handler) activeIdentifier(animalID, kind string, at time.Time) string {
	var v string
	h.db.Model(&model.Identifier{}).
		Select("value").
		Where("animal_id = ? AND kind = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to >= ?)",
			animalID, kind, at, at).
		Order("valid_from DESC").
		Limit(1).
		Scan(&v)
	return v
}

// inventoryNumber returns the current inventory number as an int, or nil.
func (h *Handler) inventoryNumber(animalID string, at time.Time) *int {
	n, err := strconv.Atoi(h.activeIdentifier(animalID, identInventory, at))
	if err != nil {
		return nil
	}
	return &n
}

// lastIdentifier is the latest value the animal carried up to at, even if its period
// has ended: a sold or culled cow is still referred to by the number she had.
func (h *Handler) lastIdentifier(animalID, kind string, at time.Time) string {
	var v string
	h.db.Model(&model.Identifier{}).
		Select("value").
		Where("animal_id = ? AND kind = ? AND valid_from <= ?", animalID, kind, at).
		Order("valid_from DESC").
		Limit(1).
		Scan(&v)
	return v
}

// displayIdentifiers: current number and INZH; for an animal no longer in the herd,
// the last ones it carried.
func (h *Handler) displayIdentifiers(a model.Animal, at time.Time) (inv any, inzh any) {
	invText := h.activeIdentifier(a.ID, identInventory, at)
	inzhText := h.activeIdentifier(a.ID, identINZH, at)
	if a.Status != "in_herd" {
		if invText == "" {
			invText = h.lastIdentifier(a.ID, identInventory, at)
		}
		if inzhText == "" {
			inzhText = h.lastIdentifier(a.ID, identINZH, at)
		}
	}
	if n, err := strconv.Atoi(invText); err == nil {
		inv = n
	}
	return inv, nilIfEmpty(inzhText)
}

// stateFor returns the animal state; animals without a state row are "young".
func (h *Handler) stateFor(animalID string) model.AnimalState {
	var s model.AnimalState
	if h.db.Where("animal_id = ?", animalID).First(&s).Error != nil {
		s.AnimalID = animalID
		s.Phys = "young"
	}
	return s
}

func (h *Handler) groupName(id *string) any {
	if id == nil {
		return nil
	}
	var name string
	if h.db.Model(&model.Group{}).Select("name").Where("id = ?", *id).Scan(&name).Error != nil || name == "" {
		return nil
	}
	return name
}

func (h *Handler) breedName(id *string) any {
	if id == nil {
		return nil
	}
	var name string
	h.db.Table("breeds").Select("name").Where("id = ?", *id).Scan(&name)
	return nilIfEmpty(name)
}

func (h *Handler) onTreatment(s model.AnimalState) bool {
	return s.TreatmentUntil != nil && !s.TreatmentUntil.Before(h.businessDate())
}

// listItem is the registry row of an animal; the passport extends it.
func (h *Handler) listItem(a model.Animal) gin.H {
	date := h.businessDate()
	s := h.stateFor(a.ID)

	inv, inzh := h.displayIdentifiers(a, date)

	var gaps int64
	h.db.Table("animal_gaps").Where("animal_id = ?", a.ID).Count(&gaps)

	var alarms int64
	h.db.Model(&model.Event{}).
		Where(`animal_id = ? AND type = 'vet_procedure' AND payload->>'result' = 'positive'
			AND payload->>'code' = 'leukosis' AND deleted_at IS NULL`, a.ID).
		Count(&alarms)

	return gin.H{
		"id":                  a.ID,
		"inv":                 inv,
		"inzh":                inzh,
		"name":                a.Name,
		"sex":                 a.Sex,
		"birth_date":          asDate(a.BirthDate),
		"breed":               h.breedName(a.BreedID),
		"group":               h.groupName(s.GroupID),
		"status":              a.Status,
		"phys":                s.Phys,
		"repro_days":          s.ReproDays,
		"lactation_no":        s.LactationNo,
		"dim":                 s.DIM,
		"last_milk_kg":        s.LastMilkKG,
		"milk_withhold_until": asDate(s.MilkWithholdUntil),
		"gaps_count":          gaps,
		"has_alarm":           alarms > 0,
		"on_treatment":        h.onTreatment(s),
	}
}

// animalSortColumns whitelists ORDER BY expressions for the registry.
var animalSortColumns = map[string]string{
	"inv":          "CASE WHEN inv.value ~ '^[0-9]+$' THEN inv.value::bigint END",
	"name":         "a.name",
	"birth_date":   "a.birth_date",
	"group":        "g.sort",
	"dim":          "s.dim",
	"last_milk_kg": "s.last_milk_kg",
	"gaps_count":   "coalesce(gc.gaps_count, 0)",
}

// animalListFrom joins the current inventory number (two date parameters) and gap counts.
const animalListFrom = `
	FROM animals a
	LEFT JOIN animal_state s ON s.animal_id = a.id
	LEFT JOIN groups g ON g.id = s.group_id
	LEFT JOIN LATERAL (
		SELECT value FROM animal_identifiers i
		WHERE i.animal_id = a.id AND i.kind = 'inventory'
			AND i.valid_from <= ? AND (i.valid_to IS NULL OR i.valid_to >= ?)
		ORDER BY i.valid_from DESC
		LIMIT 1
	) inv ON true
	LEFT JOIN (
		SELECT animal_id, count(*) gaps_count FROM animal_gaps GROUP BY animal_id
	) gc ON gc.animal_id = a.id`

// listAnimals is the filtered, sorted and paginated registry.
func (h *Handler) listAnimals(c *gin.Context) {
	var where []string
	var args []any
	add := func(cond string, values ...any) {
		where = append(where, cond)
		args = append(args, values...)
	}

	switch status := c.DefaultQuery("status", "in_herd"); status {
	case "in_herd":
		add("a.status = ?", "in_herd")
	case "disposed":
		add("a.status <> ?", "in_herd")
	case "all":
	default:
		add("a.status = ?", status)
	}
	if v := c.Query("sex"); v != "" {
		add("a.sex = ?", v)
	}
	if v := c.Query("group"); v != "" {
		add("g.name = ?", v)
	}
	if c.Query("milk_withhold") == "1" {
		add("s.milk_withhold_until >= ?", h.asOf())
	}
	if c.Query("gaps") == "1" {
		add("EXISTS (SELECT 1 FROM animal_gaps ag WHERE ag.animal_id = a.id)")
	}
	if v := c.Query("gap"); v != "" {
		add("EXISTS (SELECT 1 FROM animal_gaps ag WHERE ag.animal_id = a.id AND ag.code = ?)", v)
	}
	if c.Query("alarm") == "1" {
		add(`EXISTS (SELECT 1 FROM animal_events ev WHERE ev.animal_id = a.id
			AND ev.type = 'vet_procedure' AND ev.deleted_at IS NULL AND ev.payload->>'result' = 'positive')`)
	}
	if v := c.Query("phys"); v == "on_treatment" {
		add("(s.treatment_until >= ? OR s.milk_withhold_until >= ?)", h.asOf(), h.asOf())
	} else if v != "" {
		add("s.phys = ?", v)
	}

	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}

	sortCol, ok := animalSortColumns[c.DefaultQuery("sort", "inv")]
	if !ok {
		sortCol = animalSortColumns["inv"]
	}
	direction := "ASC"
	if c.Query("dir") == "desc" {
		direction = "DESC"
	}
	limit, offset := parsePage(c)

	fromArgs := append([]any{h.asOf(), h.asOf()}, args...)

	var total int64
	countSQL := "SELECT count(*)" + animalListFrom + whereSQL
	if err := h.db.Raw(countSQL, fromArgs...).Scan(&total).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить список животных")
		return
	}

	pageSQL := "SELECT a.*" + animalListFrom + whereSQL +
		" ORDER BY " + sortCol + " " + direction + " NULLS LAST, a.id " + direction +
		" LIMIT ? OFFSET ?"
	var animals []model.Animal
	if err := h.db.Raw(pageSQL, append(fromArgs, limit, offset)...).Scan(&animals).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить список животных")
		return
	}

	items := make([]gin.H, 0, len(animals))
	for _, a := range animals {
		items = append(items, h.listItem(a))
	}
	c.JSON(http.StatusOK, gin.H{"items": items, "total": total, "limit": limit, "offset": offset})
}
