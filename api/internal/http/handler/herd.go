package handler

import (
	"net/http"

	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

var gapTitles = map[string]string{
	"no_inzh":                 "Нет ИНЖ",
	"no_dam":                  "Нет матери",
	"no_sire":                 "Нет отца",
	"no_vet_events":           "Нет ветмероприятий",
	"overdue_test":            "Просрочено исследование",
	"calving_no_insemination": "Отёл без осеменения",
	"lactation_no_milk_tests": "Нет контрольных доек",
	"unresolved_records":      "Есть неразобранные записи",
	"group_mismatch":          "Не совпадает группа",
	"missed_milk_test_month":  "Нет контрольной дойки за месяц",
}

// gapTitle is the Russian label of a data gap or import issue code.
func gapTitle(code string) string {
	if title := gapTitles[code]; title != "" {
		return title
	}
	return code
}

const herdGroupsQuery = `
	SELECT
		coalesce(g.name, 'Без группы') name,
		coalesce(g.kind, 'unknown') kind,
		count(*) total,
		count(*) FILTER (WHERE s.phys = 'pregnant') pregnant,
		count(*) FILTER (WHERE s.phys = 'open') open,
		count(*) FILTER (WHERE s.phys = 'inseminated') inseminated,
		count(*) FILTER (WHERE coalesce(s.on_treatment, false) OR s.milk_withhold_until >= ?) on_treatment,
		count(*) FILTER (WHERE EXISTS (SELECT 1 FROM animal_gaps ag WHERE ag.animal_id = a.id)) with_gaps
	FROM animals a
	LEFT JOIN animal_state s ON s.animal_id = a.id
	LEFT JOIN groups g ON g.id = s.group_id
	WHERE a.status = 'in_herd'
	GROUP BY g.name, g.kind
	ORDER BY min(g.sort), g.name`

// herdSummary is the herd picture: counts per production group and herd-wide totals.
func (h *Handler) herdSummary(c *gin.Context) {
	var groups []struct {
		Name        string
		Kind        string
		Total       int64
		Pregnant    int64
		Open        int64
		Inseminated int64
		OnTreatment int64
		WithGaps    int64
	}
	if err := h.db.Raw(herdGroupsQuery, h.asOfDate).Scan(&groups).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить картину стада")
		return
	}

	out := []gin.H{}
	var total, withGaps, lactating int64
	for _, g := range groups {
		total += g.Total
		withGaps += g.WithGaps
		if g.Kind == "lactating" {
			lactating += g.Total
		}
		out = append(out, gin.H{
			"name":         g.Name,
			"kind":         g.Kind,
			"total":        g.Total,
			"pregnant":     g.Pregnant,
			"open":         g.Open,
			"inseminated":  g.Inseminated,
			"on_treatment": g.OnTreatment,
			"with_gaps":    g.WithGaps,
		})
	}

	var milkWithhold int64
	h.db.Model(&model.AnimalState{}).
		Joins("JOIN animals a ON a.id = animal_state.animal_id").
		Where("a.status = 'in_herd' AND milk_withhold_until >= ?", h.asOfDate).
		Count(&milkWithhold)

	var alarmCount int64
	h.db.Model(&model.Event{}).
		Where(`type = 'vet_procedure' AND payload->>'result' = 'positive' AND deleted_at IS NULL
			AND (lower(coalesce(payload->>'procedure', '')) LIKE ? OR payload->>'code' = 'leukosis')`, "%лейк%").
		Count(&alarmCount)

	c.JSON(http.StatusOK, gin.H{
		"as_of": h.asOfDate,
		"totals": gin.H{
			"in_herd":            total,
			"lactating":          lactating,
			"avg_milk_last_test": nil,
			"last_test_month":    nil,
			"with_gaps":          withGaps,
			"alarms":             alarmCount,
			"milk_withhold":      milkWithhold,
		},
		"groups":           out,
		"monthly_milk":     []any{},
		"disposal_reasons": []any{},
	})
}

// herdGaps lists animals with gaps in their history, grouped per animal.
func (h *Handler) herdGaps(c *gin.Context) {
	limit, offset := parsePage(c)

	q := h.db.Model(&model.Animal{}).
		Joins("JOIN animal_gaps ag ON ag.animal_id = animals.id").
		Where("animals.status = 'in_herd'")
	if code := c.Query("code"); code != "" {
		q = q.Where("ag.code = ?", code)
	}
	var total int64
	q.Count(&total)

	var rows []struct {
		model.Animal
		Code   string `gorm:"column:gap_code"`
		Detail string `gorm:"column:detail"`
	}
	q.Select("animals.*, ag.code gap_code, ag.detail").
		Order("ag.code, animals.id").
		Limit(limit).Offset(offset).
		Find(&rows)

	byAnimal := map[string]gin.H{}
	var order []string
	for _, r := range rows {
		item, ok := byAnimal[r.ID]
		if !ok {
			item = h.listItem(r.Animal)
			item["gaps"] = []gin.H{}
			byAnimal[r.ID] = item
			order = append(order, r.ID)
		}
		item["gaps"] = append(item["gaps"].([]gin.H), gin.H{"code": r.Code, "text": r.Detail})
	}
	animals := []gin.H{}
	for _, id := range order {
		animals = append(animals, byAnimal[id])
	}

	var codeRows []struct {
		Code  string
		Count int64
	}
	h.db.Table("animal_gaps ag").
		Select("ag.code, count(distinct ag.animal_id) count").
		Joins("JOIN animals a ON a.id = ag.animal_id").
		Where("a.status = 'in_herd'").
		Group("ag.code").
		Order("count DESC").
		Scan(&codeRows)
	codes := []gin.H{}
	for _, x := range codeRows {
		codes = append(codes, gin.H{"code": x.Code, "title": gapTitle(x.Code), "count": x.Count})
	}

	c.JSON(http.StatusOK, gin.H{
		"total": total,
		"codes": codes,
		"page":  gin.H{"items": animals, "total": total, "limit": limit, "offset": offset},
	})
}
