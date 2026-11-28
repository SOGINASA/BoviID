package handler

import (
	"fmt"
	"net/http"
	"time"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func (h *Handler) usersList(c *gin.Context) {
	var users []model.User
	h.db.Order("full_name").Find(&users)
	out := []gin.H{}
	for _, u := range users {
		out = append(out, userDTO(u))
	}
	c.JSON(http.StatusOK, out)
}

// updateUser changes the role or the active flag. Only an admin may touch admin accounts
// or grant the admin role; nobody may deactivate themselves.
func (h *Handler) updateUser(c *gin.Context) {
	actor, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var target model.User
	if h.db.First(&target, "id = ?", c.Param("id")).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Пользователь не найден")
		return
	}
	var body struct {
		Active *bool   `json:"active"`
		Role   *string `json:"role"`
	}
	if c.ShouldBindJSON(&body) != nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный JSON")
		return
	}

	switch {
	case body.Active == nil && body.Role == nil:
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Нет полей для изменения")
		return
	case target.ID == actor.ID && body.Active != nil && !*body.Active:
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Нельзя отключить свою учётную запись")
		return
	case target.Role == auth.RoleAdmin && actor.Role != auth.RoleAdmin:
		respond.Error(c, http.StatusForbidden, "forbidden", "Изменить эту учётную запись может только администратор")
		return
	case body.Role != nil && *body.Role == auth.RoleAdmin && actor.Role != auth.RoleAdmin:
		respond.Error(c, http.StatusForbidden, "forbidden", "Назначить эту роль может только администратор")
		return
	case body.Role != nil && !auth.ValidRole(*body.Role):
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Неизвестная роль",
			respond.Field("role", "Выберите роль из списка"))
		return
	}

	if body.Role != nil {
		target.Role = *body.Role
	}
	if body.Active != nil {
		target.Active = *body.Active
	}
	if err := h.db.Save(&target).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось изменить пользователя")
		return
	}
	h.writeAudit(model.Audit{
		ID:       uuid.NewString(),
		UserID:   &actor.ID,
		At:       time.Now(),
		Entity:   "user",
		EntityID: target.ID,
		Action:   "update",
		Summary:  fmt.Sprintf("%s: обновлены права доступа", target.FullName),
	})
	c.JSON(http.StatusOK, userDTO(target))
}
