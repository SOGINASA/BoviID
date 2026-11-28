package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// Conception predictions come from the trained model in the ML service (docs/ML.md).
// The history is read from PostgreSQL here; the browser never sends animal records.

const maxPredictionEvents = 20000

func notReadyPredictions(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"models_ready": false, "conception": nil, "cull_risk_90d": nil})
}

func conceptionRequest(ctx context.Context, a Animal, plan mlclient.ConceptionPlan) (mlclient.ConceptionRequest, error) {
	req := mlclient.ConceptionRequest{ContractVersion: mlclient.ContractVersion, AsOf: asOfDate,
		Animal: mlclient.ConceptionAnimal{ID: a.ID}, Plan: plan, Events: []mlclient.Event{}}
	day := func(t *time.Time) *string {
		if t == nil {
			return nil
		}
		s := t.Format("2006-01-02")
		return &s
	}
	req.Animal.BirthDate, req.Animal.ArrivalDate = day(a.BirthDate), day(a.ArrivalDate)
	if a.BreedID != nil {
		var breed string
		if err := database.WithContext(ctx).Table("breeds").Select("name").Where("id = ?", *a.BreedID).Scan(&breed).Error; err != nil {
			return req, err
		}
		if breed != "" {
			req.Animal.Breed = &breed
		}
	}
	var events []Event
	if err := database.WithContext(ctx).Select("id,animal_id,type,event_date,payload,match_confidence").
		Where("animal_id = ? AND type IN ? AND event_date <= ? AND deleted_at IS NULL", a.ID, []string{"insemination", "calving", "milk_test", "treatment"}, asOfDate).
		Order("event_date,id").Limit(maxPredictionEvents + 1).Find(&events).Error; err != nil {
		return req, err
	}
	if len(events) > maxPredictionEvents {
		return req, errors.New("prediction event limit exceeded")
	}
	for _, e := range events {
		payload := json.RawMessage(e.Payload)
		if len(payload) == 0 {
			payload = json.RawMessage(`{}`)
		}
		req.Events = append(req.Events, mlclient.Event{ID: e.ID, AnimalID: e.AnimalID, Type: e.Type, EventDate: e.EventDate.Format("2006-01-02"), Payload: payload, ReviewRequired: e.MatchConfidence == "inferred"})
	}
	return req, nil
}

func animalPredictions(c *gin.Context) {
	a, ok := requireAnimal(c)
	if !ok {
		return
	}
	c.Header("Cache-Control", "no-store")
	if rulesClient == nil {
		notReadyPredictions(c)
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	var cull any
	stored, err := storedPrediction(ctx, a.ID, "cull_risk_90d")
	if err != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось загрузить прогнозы")
		return
	}
	if stored != nil {
		cull = stored.dto()
	}
	// Chance of the next service: only for a cow or heifer in the herd that is not pregnant.
	if a.Sex != "female" || a.Status != "in_herd" || stateFor(a.ID).Phys == "pregnant" {
		ready, err := conceptionModelReady(ctx)
		if err != nil {
			fail(c, http.StatusBadGateway, "prediction_unavailable", "Сервис прогнозов недоступен. Повторите позже")
			return
		}
		c.JSON(http.StatusOK, gin.H{"models_ready": ready || cull != nil, "conception": nil, "cull_risk_90d": cull})
		return
	}
	row, err := storedPrediction(ctx, a.ID, "conception")
	if err != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось загрузить прогнозы")
		return
	}
	if row != nil {
		c.JSON(http.StatusOK, gin.H{"models_ready": true, "conception": row.dto(), "cull_risk_90d": cull})
		return
	}
	req, err := conceptionRequest(ctx, a, mlclient.ConceptionPlan{Date: asOfDate})
	if err != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось подготовить данные для прогноза")
		return
	}
	prediction, err := rulesClient.PredictConception(ctx, req)
	switch {
	case errors.Is(err, mlclient.ErrModelNotReady):
		c.JSON(http.StatusOK, gin.H{"models_ready": cull != nil, "conception": nil, "cull_risk_90d": cull})
	case errors.Is(err, mlclient.ErrInvalidInput):
		c.JSON(http.StatusOK, gin.H{"models_ready": true, "conception": nil, "cull_risk_90d": cull})
	case err != nil:
		logger.Warn("conception prediction failed", "request_id", c.GetString("request_id"), "error", err)
		fail(c, http.StatusBadGateway, "prediction_unavailable", "Сервис прогнозов недоступен. Повторите позже")
	default:
		c.JSON(http.StatusOK, gin.H{"models_ready": true, "conception": prediction, "cull_risk_90d": cull})
	}
}

func conceptionModelReady(ctx context.Context) (bool, error) {
	raw, err := rulesClient.Models(ctx)
	if err != nil {
		return false, err
	}
	var registry struct {
		Models []struct {
			Model string `json:"model"`
			Ready bool   `json:"ready_for_live_predictions"`
		} `json:"models"`
	}
	if err := json.Unmarshal(raw, &registry); err != nil {
		return false, err
	}
	for _, m := range registry.Models {
		if m.Model == "conception" && m.Ready {
			return true, nil
		}
	}
	return false, nil
}

// GET /ml/models — versions, training dates and metrics of the served models.
func mlModels(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if rulesClient == nil {
		c.JSON(http.StatusOK, gin.H{"models": []any{}})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	raw, err := rulesClient.Models(ctx)
	if err != nil {
		fail(c, http.StatusBadGateway, "prediction_unavailable", "Сервис прогнозов недоступен. Повторите позже")
		return
	}
	c.Data(http.StatusOK, "application/json; charset=utf-8", raw)
}

func predictInsemination(c *gin.Context) {
	var body struct {
		AnimalID      string  `json:"animal_id"`
		BullID        string  `json:"bull_id"`
		Date          string  `json:"date"`
		Sexed         *bool   `json:"sexed"`
		Technician    *string `json:"technician"`
		HeatDetection *string `json:"heat_detection"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		fail(c, http.StatusBadRequest, "invalid_json", "Некорректный запрос прогноза")
		return
	}
	details := map[string]string{}
	if _, err := uuid.Parse(body.AnimalID); err != nil {
		details["animal_id"] = "Выберите животное"
	}
	if _, err := uuid.Parse(body.BullID); err != nil {
		details["bull_id"] = "Выберите быка"
	}
	day, err := time.Parse("2006-01-02", body.Date)
	if err != nil || day.After(businessDate()) {
		details["date"] = "Укажите дату не позже даты учёта"
	}
	if body.HeatDetection != nil && *body.HeatDetection != "observation" && *body.HeatDetection != "synchronization" {
		details["heat_detection"] = "Проверьте способ выявления охоты"
	}
	if body.Technician != nil && len(*body.Technician) > 200 {
		details["technician"] = "Слишком длинное имя техника"
	}
	if len(details) > 0 {
		fail(c, http.StatusUnprocessableEntity, "validation", "Проверьте параметры прогноза", details)
		return
	}
	var animal Animal
	if err := database.WithContext(c.Request.Context()).First(&animal, "id=?", body.AnimalID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			fail(c, http.StatusNotFound, "not_found", "Животное не найдено")
		} else {
			fail(c, http.StatusInternalServerError, "internal", "Не удалось проверить животное")
		}
		return
	}
	if animal.BirthDate != nil && body.Date < animal.BirthDate.Format("2006-01-02") {
		fail(c, http.StatusUnprocessableEntity, "validation", "Дата раньше даты рождения животного", map[string]string{"date": "Проверьте дату"})
		return
	}
	if animal.Sex != "female" || animal.Status != "in_herd" {
		fail(c, http.StatusUnprocessableEntity, "invalid_state", "Прогноз доступен для самки в стаде")
		return
	}
	var bull struct{ Code, Name string }
	result := database.WithContext(c.Request.Context()).Table("bulls").Select("code,name").Where("id=?", body.BullID).Limit(1).Scan(&bull)
	if result.Error != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось проверить быка")
		return
	}
	if result.RowsAffected == 0 {
		fail(c, http.StatusNotFound, "not_found", "Бык не найден")
		return
	}
	c.Header("Cache-Control", "no-store")
	if rulesClient == nil {
		fail(c, http.StatusServiceUnavailable, "model_not_ready", "Модель прогноза оплодотворения ещё не подключена")
		return
	}
	plan := mlclient.ConceptionPlan{Date: body.Date, Sexed: body.Sexed, Technician: body.Technician, HeatDetection: body.HeatDetection}
	if bull.Code != "" {
		plan.BullCode = &bull.Code
	}
	if bull.Name != "" {
		plan.BullName = &bull.Name
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	req, err := conceptionRequest(ctx, animal, plan)
	if err != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось подготовить данные для прогноза")
		return
	}
	prediction, err := rulesClient.PredictConception(ctx, req)
	switch {
	case errors.Is(err, mlclient.ErrModelNotReady):
		fail(c, http.StatusServiceUnavailable, "model_not_ready", "Модель прогноза оплодотворения ещё не подключена")
	case errors.Is(err, mlclient.ErrInvalidInput):
		fail(c, http.StatusUnprocessableEntity, "validation", "Для этой даты или истории животного прогноз недоступен", map[string]string{"date": "Модель проверена для осеменений с 01.01.2026"})
	case err != nil:
		logger.Warn("insemination prediction failed", "request_id", c.GetString("request_id"), "error", err)
		fail(c, http.StatusBadGateway, "prediction_unavailable", "Сервис прогнозов недоступен. Повторите позже")
	default:
		c.JSON(http.StatusOK, prediction)
	}
}
