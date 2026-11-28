package handler

import (
	"errors"
	"net/http"
	"time"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// deleteEvent soft-deletes a fresh manual record and rolls back the state it changed.
// Only the author (or an admin) may do it within undoWindow; the audit record stays.
func (h *Handler) deleteEvent(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var e model.Event
	if h.db.Where("id = ? AND deleted_at IS NULL", c.Param("id")).First(&e).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Запись не найдена")
		return
	}
	if !auth.Can(u.Role, eventPermissions[e.Type]) {
		respond.Error(c, http.StatusForbidden, "forbidden", "Недостаточно прав для отмены этой записи")
		return
	}
	if e.CreatedBy != u.ID && u.Role != auth.RoleAdmin {
		respond.Error(c, http.StatusForbidden, "forbidden",
			"Отменить запись может только её автор или администратор")
		return
	}
	if e.Source != "manual" || time.Since(e.CreatedAt) > undoWindow {
		respond.Error(c, http.StatusConflict, "cannot_undo", "Отменить можно только недавно внесённую запись")
		return
	}

	err := h.db.Transaction(func(tx *gorm.DB) error { return h.undoEvent(tx, e, u) })
	if errors.Is(err, errCalfHasHistory) {
		respond.Error(c, http.StatusConflict, "has_related_history",
			"Нельзя отменить отёл: у созданного телёнка уже есть история")
		return
	}
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось отменить запись")
		return
	}
	h.refreshPredictionsAsync(e.AnimalID)
	c.JSON(http.StatusOK, gin.H{"ok": true, "animal_id": e.AnimalID})
}

func (h *Handler) undoEvent(tx *gorm.DB, e model.Event, u model.User) error {
	now := time.Now()
	p := eventPayload(e)

	// Steps that must run before the event is marked deleted.
	switch e.Type {
	case model.EventCalving:
		if err := deleteNewCalves(tx, p); err != nil {
			return err
		}
	case model.EventPregnancyCheck:
		if err := clearCheckResult(tx, e); err != nil {
			return err
		}
	}

	if err := tx.Model(&e).Update("deleted_at", now).Error; err != nil {
		return err
	}

	// Recompute the state from the remaining records.
	var err error
	switch e.Type {
	case model.EventCalving:
		err = h.recomputeAfterCalving(tx, e.AnimalID)
	case model.EventPregnancyCheck:
		err = recomputePhysAfterCheck(tx, e.AnimalID)
	case model.EventTreatment:
		err = h.recomputeTreatment(tx, e.AnimalID)
	case model.EventMovement:
		err = restoreGroup(tx, e.AnimalID, stringValue(p["from_group"]))
	case model.EventDisposal:
		err = tx.Model(&model.Animal{}).Where("id = ?", e.AnimalID).Update("status", "in_herd").Error
	}
	if err != nil {
		return err
	}

	return tx.Create(&model.Audit{
		ID:       uuid.NewString(),
		UserID:   &u.ID,
		At:       now,
		Entity:   "event",
		EntityID: e.ID,
		AnimalID: &e.AnimalID,
		Action:   "delete",
		Summary:  "Запись отменена",
	}).Error
}

// deleteNewCalves removes calves created by the calving, unless they already have records.
func deleteNewCalves(tx *gorm.DB, p map[string]any) error {
	for _, calf := range arrayValue(p["calves"]) {
		id := stringValue(calf["animal_id"])
		if id == "" {
			continue
		}
		// its own birth record was written together with the calving and goes with it
		var count int64
		if err := tx.Model(&model.Event{}).Where("animal_id = ? AND type <> 'birth'", id).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return errCalfHasHistory
		}
		if err := tx.Unscoped().Where("animal_id = ? AND type = 'birth'", id).Delete(&model.Event{}).Error; err != nil {
			return err
		}
		if err := tx.Delete(&model.Animal{}, "id = ?", id).Error; err != nil {
			return err
		}
	}
	return nil
}

// clearCheckResult removes the result the pregnancy check wrote onto its insemination.
func clearCheckResult(tx *gorm.DB, check model.Event) error {
	var insemination model.Event
	err := tx.Where(`animal_id = ? AND type = 'insemination' AND event_date <= ?
			AND payload->>'check_date' = ? AND deleted_at IS NULL`,
		check.AnimalID, check.EventDate, formatDate(check.EventDate)).
		Order("event_date DESC, created_at DESC").
		First(&insemination).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	p := eventPayload(insemination)
	delete(p, "check_date")
	delete(p, "check_result")
	return setPayload(tx, &insemination, p)
}

func (h *Handler) recomputeAfterCalving(tx *gorm.DB, animalID string) error {
	var remaining []model.Event
	err := tx.Where("animal_id = ? AND type = 'calving' AND deleted_at IS NULL", animalID).
		Order("event_date DESC").
		Find(&remaining).Error
	if err != nil {
		return err
	}
	state := h.stateFor(animalID)
	state.LactationNo = len(remaining)
	state.DIM = nil
	state.Phys = "open"
	if len(remaining) > 0 {
		dim := max(daysBetween(remaining[0].EventDate, h.businessDate()), 0)
		state.DIM = &dim
	}
	return tx.Save(&state).Error
}

func recomputePhysAfterCheck(tx *gorm.DB, animalID string) error {
	var latest model.Event
	err := tx.Where("animal_id = ? AND type = 'insemination' AND deleted_at IS NULL", animalID).
		Order("event_date DESC, created_at DESC").
		First(&latest).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	phys := "inseminated"
	if result := stringValue(eventPayload(latest)["check_result"]); result == "pregnant" || result == "open" {
		phys = result
	}
	return tx.Model(&model.AnimalState{}).Where("animal_id = ?", animalID).Update("phys", phys).Error
}

// recomputeTreatment rebuilds the course and milk withholding from the remaining treatments.
func (h *Handler) recomputeTreatment(tx *gorm.DB, animalID string) error {
	var treatments []model.Event
	err := tx.Where("animal_id = ? AND type = 'treatment' AND deleted_at IS NULL", animalID).
		Order("event_date DESC, created_at DESC").
		Find(&treatments).Error
	if err != nil {
		return err
	}

	state := h.stateFor(animalID)
	state.TreatmentUntil = nil
	state.MilkWithholdUntil = nil
	state.MilkWithholdDrug = nil
	state.MilkWithholdDiagnosis = nil
	state.MilkWithholdTreatmentID = nil
	for _, t := range treatments {
		p := eventPayload(t)
		courseEnd, milkOK := treatmentPeriod(t.EventDate, p)
		if state.TreatmentUntil == nil || courseEnd.After(*state.TreatmentUntil) {
			state.TreatmentUntil = &courseEnd
		}
		if state.MilkWithholdUntil == nil || milkOK.After(*state.MilkWithholdUntil) {
			drug := stringValue(p["drug"])
			diagnosis := stringValue(p["diagnosis"])
			id := t.ID
			state.MilkWithholdUntil = &milkOK
			state.MilkWithholdDrug = &drug
			state.MilkWithholdDiagnosis = &diagnosis
			state.MilkWithholdTreatmentID = &id
		}
	}
	state.OnTreatment = h.onTreatment(state)
	return tx.Save(&state).Error
}

// restoreGroup moves the animal back to the group it was in before the movement.
func restoreGroup(tx *gorm.DB, animalID, fromGroup string) error {
	var groupID *string
	var group model.Group
	if fromGroup != "" && tx.Where("name = ?", fromGroup).First(&group).Error == nil {
		groupID = &group.ID
	}
	return tx.Model(&model.AnimalState{}).Where("animal_id = ?", animalID).Update("group_id", groupID).Error
}
