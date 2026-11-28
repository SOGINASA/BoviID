package handler

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// bulkProcedure records one vet procedure for a whole group or a list of animals.
func (h *Handler) bulkProcedure(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var body map[string]any
	if c.ShouldBindJSON(&body) != nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный JSON")
		return
	}

	ids := []string{}
	if group := stringValue(body["group"]); group != "" {
		h.db.Raw(`SELECT a.id FROM animals a
			JOIN animal_state s ON s.animal_id = a.id
			JOIN groups g ON g.id = s.group_id
			WHERE a.status = 'in_herd' AND g.name = ?`, group).Scan(&ids)
	} else if raw, ok := body["animal_ids"].([]any); ok {
		for _, v := range raw {
			ids = append(ids, stringValue(v))
		}
	}
	if len(ids) == 0 {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "В группе нет животных",
			respond.Field("group", "Выберите группу"))
		return
	}
	if len(ids) > 1000 {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Слишком много животных в одной операции")
		return
	}
	date, err := time.Parse(time.DateOnly, stringValue(body["date"]))
	if err != nil {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте дату",
			respond.Field("date", "Поле обязательно"))
		return
	}

	procedure := stringValue(body["procedure"])
	raw, _ := json.Marshal(body)
	now := time.Now()
	err = h.db.Transaction(func(tx *gorm.DB) error {
		for _, id := range ids {
			var a model.Animal
			if tx.First(&a, "id = ? AND status = 'in_herd'", id).Error != nil {
				return errors.New("animal not found")
			}
			e := model.Event{
				ID:              uuid.NewString(),
				AnimalID:        id,
				Type:            model.EventVetProcedure,
				EventDate:       date,
				CreatedAt:       now,
				CreatedBy:       u.ID,
				Source:          "manual",
				Raw:             datatypes.JSON(raw),
				Payload:         datatypes.JSON(raw),
				MatchConfidence: "manual",
			}
			if err := tx.Create(&e).Error; err != nil {
				return err
			}
			animalID := id
			err := tx.Create(&model.Audit{
				ID:       uuid.NewString(),
				UserID:   &u.ID,
				At:       now,
				Entity:   "event",
				EntityID: e.ID,
				AnimalID: &animalID,
				Action:   "create",
				Summary:  "Ветмероприятие: " + procedure,
			}).Error
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		respond.Error(c, http.StatusUnprocessableEntity, "validation",
			"Не удалось записать мероприятие для выбранной группы")
		return
	}
	c.JSON(http.StatusCreated, gin.H{
		"count":   len(ids),
		"message": fmt.Sprintf("%s: записано на %d гол.", procedure, len(ids)),
	})
}
