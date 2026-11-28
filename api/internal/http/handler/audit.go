package handler

import (
	"net/http"

	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// auditList is the global change log, newest first.
func (h *Handler) auditList(c *gin.Context) {
	limit, offset := parsePage(c)

	var total int64
	h.db.Model(&model.Audit{}).Count(&total)
	var rows []model.Audit
	h.db.Order("at DESC, id DESC").Limit(limit).Offset(offset).Find(&rows)

	items := []gin.H{}
	for _, a := range rows {
		u := h.author(a.UserID)
		items = append(items, gin.H{
			"id":        a.ID,
			"at":        a.At,
			"user":      u.FullName,
			"role":      u.Role,
			"entity":    a.Entity,
			"entity_id": a.EntityID,
			"animal_id": a.AnimalID,
			"action":    a.Action,
			"summary":   a.Summary,
		})
	}
	c.JSON(http.StatusOK, gin.H{"items": items, "total": total, "limit": limit, "offset": offset})
}
