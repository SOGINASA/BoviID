package handler

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

const searchQuery = `
	SELECT DISTINCT ON (a.id)
		a.*,
		i.value,
		CASE WHEN i.kind = 'inventory' THEN 'inv' WHEN i.kind = 'inzh' THEN 'inzh' ELSE 'name' END matched,
		g.name AS group
	FROM animals a
	LEFT JOIN animal_identifiers i ON i.animal_id = a.id
	LEFT JOIN animal_state s ON s.animal_id = a.id
	LEFT JOIN groups g ON g.id = s.group_id
	WHERE replace(upper(coalesce(i.value, '')), ' ', '') LIKE ?
		OR upper(coalesce(a.name, '')) LIKE ?
	ORDER BY a.id, CASE WHEN a.status = 'in_herd' THEN 0 ELSE 1 END
	LIMIT 10`

// search finds animals by inventory number, INZH (with or without the "KZ" prefix) or name.
func (h *Handler) search(c *gin.Context) {
	term := strings.TrimSpace(c.Query("q"))
	if term == "" {
		c.JSON(http.StatusOK, []any{})
		return
	}
	if runes := []rune(term); len(runes) > 100 {
		term = string(runes[:100])
	}

	compact := strings.ToUpper(strings.Join(strings.Fields(term), ""))
	if strings.HasPrefix(compact, "T") {
		compact = "KZ" + compact
	}
	identifierLike := "%" + compact + "%"
	nameLike := "%" + strings.ToUpper(term) + "%"

	var hits []struct {
		model.Animal
		Value     string  `gorm:"column:value"`
		Match     string  `gorm:"column:matched"`
		GroupName *string `gorm:"column:group"`
	}
	h.db.Raw(searchQuery, identifierLike, nameLike).Scan(&hits)

	date := h.businessDate()
	out := make([]gin.H, 0, len(hits))
	for _, hit := range hits {
		invText := hit.Value
		if hit.Match != "inv" {
			invText = h.activeIdentifier(hit.ID, identInventory, date)
		}
		var inv any
		if n, _ := strconv.Atoi(invText); n != 0 {
			inv = n
		}
		out = append(out, gin.H{
			"id":      hit.ID,
			"inv":     inv,
			"inzh":    nilIfEmpty(h.activeIdentifier(hit.ID, identINZH, date)),
			"name":    hit.Name,
			"group":   hit.GroupName,
			"status":  hit.Status,
			"matched": hit.Match,
		})
	}
	c.JSON(http.StatusOK, out)
}
