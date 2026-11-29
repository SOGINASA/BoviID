package handler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// Import review queue: rows the importer could not place automatically.

var inzhPattern = regexp.MustCompile(`^KZT\d{9}$`)

// vetSheets are the only sheets a veterinarian may resolve.
var vetSheets = map[string]bool{"Ветжурнал": true, "Ветмероприятия": true}

// Review-queue titles and order (the same as the mock, web/mock/server.ts ISSUE_TITLE / ISSUE_ORDER):
// matches a person can settle fastest and that block history come first.
var issueTitles = map[string]string{
	"name_only":           "Только кличка, несколько кандидатов",
	"name_only_inferred":  "Только кличка, привязано — подтвердить",
	"name_mismatch":       "Кличка не совпадает с номером",
	"animal_not_found":    "Животное не найдено",
	"inzh_duplicate":      "Дубль ИНЖ",
	"inzh_missing":        "Нет ИНЖ",
	"inzh_invalid":        "ИНЖ неверного формата",
	"status_mismatch":     "Статус реестра ≠ акт выбытия",
	"twins_incomplete":    "Двойня записана одним телёнком",
	"lactation_zero":      "№ лактации = 0",
	"inzh_ambiguous":      "ИНЖ у нескольких животных",
	"inzh_not_found":      "ИНЖ не найден",
	"pregnant_no_calving": "Стельная по УЗИ, но отёла нет 300+ дней",
}

var issueOrder = []string{
	"name_only_inferred", "name_only", "name_mismatch", "animal_not_found", "inzh_duplicate",
	"inzh_missing", "inzh_invalid", "status_mismatch", "pregnant_no_calving", "lactation_zero",
	"twins_incomplete",
}

func issueTitle(code string) string {
	if t := issueTitles[code]; t != "" {
		return t
	}
	return code
}

// issueOrderSQL sorts the queue by issueOrder, unknown codes last, then by sheet and row.
func issueOrderSQL() string {
	var b strings.Builder
	b.WriteString("CASE code")
	for i, code := range issueOrder {
		fmt.Fprintf(&b, " WHEN '%s' THEN %d", code, i)
	}
	fmt.Fprintf(&b, " ELSE %d END, sheet, row, id", len(issueOrder))
	return b.String()
}

// animalCards resolves animal ids to list items once per request (candidates repeat across issues).
type animalCards struct {
	h     *Handler
	cache map[string]gin.H
}

func (h *Handler) newAnimalCards() *animalCards {
	return &animalCards{h: h, cache: map[string]gin.H{}}
}

func (ac *animalCards) preload(ids []string) {
	missing := []string{}
	for _, id := range ids {
		if _, ok := ac.cache[id]; !ok {
			missing = append(missing, id)
		}
	}
	if len(missing) == 0 {
		return
	}
	var animals []model.Animal
	ac.h.db.Where("id IN ?", missing).Find(&animals)
	for i, item := range ac.h.listItems(animals) {
		ac.cache[animals[i].ID] = item
	}
	for _, id := range missing {
		if _, ok := ac.cache[id]; !ok {
			ac.cache[id] = nil // unknown id: the candidate is dropped
		}
	}
}

func (ac *animalCards) get(id string) gin.H {
	ac.preload([]string{id})
	return ac.cache[id]
}

type storedCandidate struct {
	AnimalID string   `json:"animal_id"`
	Reasons  []string `json:"reasons"`
	Score    float64  `json:"score"`
}

func candidateIDs(i model.ImportIssue) []string {
	var stored []storedCandidate
	_ = json.Unmarshal(i.Candidates, &stored)
	ids := make([]string, 0, len(stored)+1)
	for _, c := range stored {
		if c.AnimalID != "" {
			ids = append(ids, c.AnimalID)
		}
	}
	if i.AnimalID != nil {
		ids = append(ids, *i.AnimalID)
	}
	return ids
}

func (h *Handler) issueDTO(i model.ImportIssue) gin.H {
	return h.issueDTOWith(i, h.newAnimalCards())
}

func (h *Handler) issueDTOWith(i model.ImportIssue, cards *animalCards) gin.H {
	raw := map[string]any{}
	_ = json.Unmarshal(i.Raw, &raw)

	// Stored candidates carry only ids; the review screen needs the animal card.
	var stored []storedCandidate
	_ = json.Unmarshal(i.Candidates, &stored)
	sort.SliceStable(stored, func(a, b int) bool { return stored[a].Score > stored[b].Score })
	candidates := []gin.H{}
	for _, c := range stored {
		card := cards.get(c.AnimalID)
		if card == nil {
			continue
		}
		reasons := c.Reasons
		if reasons == nil {
			reasons = []string{}
		}
		candidates = append(candidates, gin.H{"animal": card, "reasons": reasons})
	}

	var linked any
	if i.AnimalID != nil {
		if card := cards.get(*i.AnimalID); card != nil {
			linked = card
		}
	}

	var resolution any
	if len(i.Resolution) > 0 {
		var obj map[string]any
		if json.Unmarshal(i.Resolution, &obj) == nil {
			resolution = obj["summary"]
		}
		if resolution == nil {
			resolution = string(i.Resolution)
		}
	}

	return gin.H{
		"id":            i.ID,
		"batch_id":      i.BatchID,
		"sheet":         i.Sheet,
		"row":           i.Row,
		"code":          i.Code,
		"severity":      i.Severity,
		"message":       i.Message,
		"raw":           raw,
		"candidates":    candidates,
		"linked_animal": linked,
		"status":        i.Status,
		"resolution":    resolution,
	}
}

func (h *Handler) issueCounts(c *gin.Context) {
	open := h.db.Model(&model.ImportIssue{}).Where("status = 'open'")

	var total int64
	open.Session(&gorm.Session{}).Count(&total)

	var sheets []struct {
		Sheet string
		Count int64
	}
	open.Session(&gorm.Session{}).
		Select("sheet, count(*) count").Group("sheet").Order("count DESC").
		Scan(&sheets)
	bySheet := []gin.H{}
	for _, r := range sheets {
		bySheet = append(bySheet, gin.H{"sheet": r.Sheet, "count": r.Count})
	}

	var codes []struct {
		Code  string
		Count int64
	}
	open.Session(&gorm.Session{}).
		Select("code, count(*) count").Group("code").Order("count DESC").
		Scan(&codes)
	byCode := []gin.H{}
	for _, r := range codes {
		byCode = append(byCode, gin.H{"code": r.Code, "title": issueTitle(r.Code), "count": r.Count})
	}

	c.JSON(http.StatusOK, gin.H{"total_open": total, "by_sheet": bySheet, "by_code": byCode})
}

func (h *Handler) issuesList(c *gin.Context) {
	limit, offset := parsePage(c)
	q := h.db.Model(&model.ImportIssue{})
	if status := c.DefaultQuery("status", "open"); status != "all" {
		q = q.Where("status = ?", status)
	}
	if v := c.Query("sheet"); v != "" {
		q = q.Where("sheet = ?", v)
	}
	if v := c.Query("code"); v != "" {
		q = q.Where("code = ?", v)
	}

	var total int64
	if q.Count(&total).Error != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить очередь разбора")
		return
	}
	var rows []model.ImportIssue
	if q.Order(issueOrderSQL()).Limit(limit).Offset(offset).Find(&rows).Error != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить очередь разбора")
		return
	}
	cards := h.newAnimalCards()
	ids := []string{}
	for _, r := range rows {
		ids = append(ids, candidateIDs(r)...)
	}
	cards.preload(ids)
	items := make([]gin.H, 0, len(rows))
	for _, r := range rows {
		items = append(items, h.issueDTOWith(r, cards))
	}
	c.JSON(http.StatusOK, gin.H{"items": items, "total": total, "limit": limit, "offset": offset})
}

// normalizeINZH removes spaces, upper-cases and restores a missing "KZ" prefix.
func normalizeINZH(value string) string {
	v := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(value), " ", ""))
	if strings.HasPrefix(v, "T") {
		v = "KZ" + v
	}
	return v
}

// resolveIssue applies a reviewer's decision: link, create, set_inzh, accept or ignore.
func (h *Handler) resolveIssue(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var body struct {
		Action   string `json:"action"`
		AnimalID string `json:"animal_id"`
		Value    string `json:"value"`
		Sex      string `json:"sex"`
	}
	if c.ShouldBindJSON(&body) != nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный JSON")
		return
	}

	var issue model.ImportIssue
	if h.db.First(&issue, "id = ?", c.Param("id")).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Запись для разбора не найдена")
		return
	}
	if issue.Status != "open" {
		respond.Error(c, http.StatusConflict, "already_resolved", "Запись уже разобрана")
		return
	}
	if u.Role == auth.RoleVet && !vetSheets[issue.Sheet] {
		respond.Error(c, http.StatusForbidden, "forbidden", "Ветврач разбирает только ветеринарные записи")
		return
	}

	var animal model.Animal
	var inzh string
	switch body.Action {
	case "link":
		// Records are historical: the right cow may have left the herd since (candidates are
		// "in the herd on the record date"), so any existing animal can be chosen.
		if h.db.First(&animal, "id = ?", body.AnimalID).Error != nil {
			respond.Error(c, http.StatusUnprocessableEntity, "validation", "Выберите животное из списка кандидатов",
				respond.Field("animal_id", "Животное не найдено"))
			return
		}
		issue.AnimalID = &animal.ID
	case "set_inzh":
		if issue.AnimalID == nil {
			respond.Error(c, http.StatusUnprocessableEntity, "validation",
				"У записи нет животного для присвоения ИНЖ")
			return
		}
		if h.db.First(&animal, "id = ?", *issue.AnimalID).Error != nil {
			respond.Error(c, http.StatusNotFound, "not_found", "Животное не найдено")
			return
		}
		inzh = normalizeINZH(body.Value)
		if !inzhPattern.MatchString(inzh) {
			respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте ИНЖ",
				respond.Field("value", "Введите KZT и 9 цифр"))
			return
		}
	}

	var plan newAnimalPlan
	if body.Action == "create" {
		var problem string
		plan, problem = h.planNewAnimal(issue, body.Sex)
		if problem != "" {
			respond.Error(c, http.StatusUnprocessableEntity, "validation", problem)
			return
		}
	}

	status := "resolved"
	var summary string
	switch body.Action {
	case "link":
		inv, _ := h.displayIdentifiers(animal, h.businessDate())
		label := "без номера"
		if inv != nil {
			label = fmt.Sprint(inv)
		}
		summary = "Привязано к инв. № " + label
		if animal.Name != nil && *animal.Name != "" {
			summary += " (" + *animal.Name + ")"
		}
	case "set_inzh":
		summary = "Присвоен ИНЖ " + inzh
	case "accept":
		summary = "Принято как есть"
	case "ignore":
		status = "ignored"
		summary = "Пропущено"
	case "create":
		summary = fmt.Sprintf("Создано животное инв. № %s", plan.inv)
	default:
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Неизвестное действие")
		return
	}

	now := time.Now()
	var resolution []byte
	err := h.db.Transaction(func(tx *gorm.DB) error {
		if body.Action == "create" {
			id, err := createAnimalFromIssue(tx, plan)
			if err != nil {
				return err
			}
			issue.AnimalID = &id
			animal.ID = id
		}
		if body.Action == "set_inzh" {
			from := h.businessDate()
			identifier := model.Identifier{
				ID:        uuid.NewString(),
				AnimalID:  animal.ID,
				Kind:      identINZH,
				Value:     inzh,
				ValidFrom: &from,
			}
			if err := tx.Create(&identifier).Error; err != nil {
				return err
			}
		}
		if (body.Action == "link" || body.Action == "create") && issue.Sheet == "Ветжурнал" {
			err := tx.Model(&model.Event{}).
				Where("import_batch_id = ? AND source_sheet = ? AND source_row = ? AND type = 'treatment'",
					issue.BatchID, issue.Sheet, issue.Row).
				Updates(map[string]any{"animal_id": animal.ID, "match_confidence": "manual"}).Error
			if err != nil {
				return err
			}
		}
		animalRef := body.AnimalID
		if issue.AnimalID != nil {
			animalRef = *issue.AnimalID
		}
		resolution, _ = json.Marshal(gin.H{"summary": summary, "action": body.Action, "animal_id": animalRef})
		err := tx.Model(&issue).Updates(map[string]any{
			"status":      status,
			"animal_id":   issue.AnimalID,
			"resolution":  datatypes.JSON(resolution),
			"resolved_by": u.ID,
			"resolved_at": now,
		}).Error
		if err != nil {
			return err
		}
		if issue.AnimalID != nil && body.Action != "ignore" {
			err := tx.Exec("DELETE FROM animal_gaps WHERE animal_id = ? AND code = 'unresolved_records'",
				*issue.AnimalID).Error
			if err != nil {
				return err
			}
		}
		return tx.Create(&model.Audit{
			ID:       uuid.NewString(),
			UserID:   &u.ID,
			At:       now,
			Entity:   "import_issue",
			EntityID: issue.ID,
			AnimalID: issue.AnimalID,
			Action:   "resolve",
			Summary:  fmt.Sprintf("%s, строка %d: %s", issue.Sheet, issue.Row, summary),
		}).Error
	})
	if err != nil {
		respond.Error(c, http.StatusConflict, "conflict",
			"Не удалось сохранить решение; проверьте, не назначен ли этот ИНЖ другому животному")
		return
	}

	issue.Status = status
	issue.Resolution = resolution
	c.JSON(http.StatusOK, h.issueDTO(issue))
}
