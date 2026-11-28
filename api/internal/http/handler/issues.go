package handler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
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

func (h *Handler) issueDTO(i model.ImportIssue) gin.H {
	raw := map[string]any{}
	_ = json.Unmarshal(i.Raw, &raw)
	var candidates []any
	_ = json.Unmarshal(i.Candidates, &candidates)

	var linked any
	if i.AnimalID != nil {
		var a model.Animal
		if h.db.First(&a, "id = ?", *i.AnimalID).Error == nil {
			linked = h.listItem(a)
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
		byCode = append(byCode, gin.H{"code": r.Code, "title": gapTitle(r.Code), "count": r.Count})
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
	if q.Order("sheet, row, id").Limit(limit).Offset(offset).Find(&rows).Error != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить очередь разбора")
		return
	}
	items := make([]gin.H, 0, len(rows))
	for _, r := range rows {
		items = append(items, h.issueDTO(r))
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

// resolveIssue applies a reviewer's decision: link, set_inzh, accept or ignore.
func (h *Handler) resolveIssue(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var body struct {
		Action   string `json:"action"`
		AnimalID string `json:"animal_id"`
		Value    string `json:"value"`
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
		if h.db.First(&animal, "id = ? AND status = 'in_herd'", body.AnimalID).Error != nil {
			respond.Error(c, http.StatusUnprocessableEntity, "validation", "Выберите животное из стада",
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

	status := "resolved"
	var summary string
	switch body.Action {
	case "link":
		summary = fmt.Sprintf("Привязано к животному %s", animal.ID)
	case "set_inzh":
		summary = "Присвоен ИНЖ " + inzh
	case "accept":
		summary = "Принято как есть"
	case "ignore":
		status = "ignored"
		summary = "Пропущено"
	case "create":
		respond.Error(c, http.StatusNotImplemented, "not_implemented",
			"Создание нового животного из записи пока не поддерживается")
		return
	default:
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Неизвестное действие")
		return
	}

	now := time.Now()
	resolution, _ := json.Marshal(gin.H{"summary": summary, "action": body.Action, "animal_id": body.AnimalID})
	err := h.db.Transaction(func(tx *gorm.DB) error {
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
		if body.Action == "link" && issue.Sheet == "Ветжурнал" {
			err := tx.Model(&model.Event{}).
				Where("import_batch_id = ? AND source_sheet = ? AND source_row = ? AND type = 'treatment'",
					issue.BatchID, issue.Sheet, issue.Row).
				Updates(map[string]any{"animal_id": animal.ID, "match_confidence": "manual"}).Error
			if err != nil {
				return err
			}
		}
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
