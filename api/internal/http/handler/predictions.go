package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// Model predictions come from the trained artifacts in the ML service (docs/ML.md).
// The history is read from PostgreSQL here; the browser never sends animal records.

const maxPredictionEvents = 20000

// predictionEventTypes are the event types the conception model reads for one animal.
var predictionEventTypes = []string{
	model.EventInsemination, model.EventCalving, model.EventMilkTest, model.EventTreatment,
}

const predictionUnavailable = "Сервис прогнозов недоступен. Повторите позже"

func toMLEvent(e model.Event) mlclient.Event {
	payload := json.RawMessage(e.Payload)
	if len(payload) == 0 {
		payload = json.RawMessage(`{}`)
	}
	return mlclient.Event{
		ID: e.ID, AnimalID: e.AnimalID, Type: e.Type, EventDate: formatDate(e.EventDate),
		Payload: payload, ReviewRequired: e.MatchConfidence == "inferred",
	}
}

func optionalDate(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := formatDate(*t)
	return &s
}

func (h *Handler) conceptionRequest(
	ctx context.Context, a model.Animal, plan mlclient.ConceptionPlan,
) (mlclient.ConceptionRequest, error) {
	asOf := h.asOf()
	req := mlclient.ConceptionRequest{
		ContractVersion: mlclient.ContractVersion, AsOf: asOf, Plan: plan, Events: []mlclient.Event{},
		Animal: mlclient.ConceptionAnimal{ID: a.ID, BirthDate: optionalDate(a.BirthDate), ArrivalDate: optionalDate(a.ArrivalDate)},
	}
	if a.BreedID != nil {
		var breed string
		if err := h.db.WithContext(ctx).Table("breeds").Select("name").Where("id = ?", *a.BreedID).Scan(&breed).Error; err != nil {
			return req, err
		}
		if breed != "" {
			req.Animal.Breed = &breed
		}
	}
	var events []model.Event
	err := h.db.WithContext(ctx).Select("id, animal_id, type, event_date, payload, match_confidence").
		Where("animal_id = ? AND type IN ? AND event_date <= ? AND deleted_at IS NULL", a.ID, predictionEventTypes, asOf).
		Order("event_date, id").Limit(maxPredictionEvents + 1).Find(&events).Error
	if err != nil {
		return req, err
	}
	if len(events) > maxPredictionEvents {
		return req, errors.New("prediction event limit exceeded")
	}
	for _, e := range events {
		req.Events = append(req.Events, toMLEvent(e))
	}
	return req, nil
}

// animalPredictions handles GET /animals/:id/predictions.
func (h *Handler) animalPredictions(c *gin.Context) {
	a, ok := h.requireAnimal(c)
	if !ok {
		return
	}
	c.Header("Cache-Control", "no-store")
	if h.rules == nil {
		c.JSON(http.StatusOK, gin.H{"models_ready": false, "conception": nil, "cull_risk_90d": nil})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()

	var cull any
	stored, err := h.storedPrediction(ctx, a.ID, "cull_risk_90d")
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить прогнозы")
		return
	}
	if stored != nil {
		cull = predictionDTO(*stored)
	}

	// Chance of the next service: only for a cow or heifer in the herd that is not pregnant.
	if a.Sex != "female" || a.Status != "in_herd" || h.stateFor(a.ID).Phys == "pregnant" {
		ready, err := h.modelReady(ctx, "conception")
		if err != nil {
			respond.Error(c, http.StatusBadGateway, "prediction_unavailable", predictionUnavailable)
			return
		}
		c.JSON(http.StatusOK, gin.H{"models_ready": ready || cull != nil, "conception": nil, "cull_risk_90d": cull})
		return
	}
	row, err := h.storedPrediction(ctx, a.ID, "conception")
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить прогнозы")
		return
	}
	if row != nil {
		c.JSON(http.StatusOK, gin.H{"models_ready": true, "conception": predictionDTO(*row), "cull_risk_90d": cull})
		return
	}
	req, err := h.conceptionRequest(ctx, a, mlclient.ConceptionPlan{Date: h.asOf()})
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось подготовить данные для прогноза")
		return
	}
	prediction, err := h.rules.PredictConception(ctx, req)
	switch {
	case errors.Is(err, mlclient.ErrModelNotReady):
		c.JSON(http.StatusOK, gin.H{"models_ready": cull != nil, "conception": nil, "cull_risk_90d": cull})
	case errors.Is(err, mlclient.ErrInvalidInput):
		c.JSON(http.StatusOK, gin.H{"models_ready": true, "conception": nil, "cull_risk_90d": cull})
	case err != nil:
		h.log.Warn("conception prediction failed", "request_id", c.GetString("request_id"), "error", err)
		respond.Error(c, http.StatusBadGateway, "prediction_unavailable", predictionUnavailable)
	default:
		c.JSON(http.StatusOK, gin.H{"models_ready": true, "conception": prediction, "cull_risk_90d": cull})
	}
}

// modelRegistry is the part of GET /v1/models the API reads.
type modelRegistry struct {
	Models []struct {
		Model     string `json:"model"`
		Ready     bool   `json:"ready_for_live_predictions"`
		Threshold struct {
			Value *float64 `json:"value"`
		} `json:"threshold"`
	} `json:"models"`
}

func (h *Handler) modelRegistry(ctx context.Context) (modelRegistry, error) {
	var registry modelRegistry
	raw, err := h.rules.Models(ctx)
	if err != nil {
		return registry, err
	}
	err = json.Unmarshal(raw, &registry)
	return registry, err
}

// modelReady reports whether the ML service serves the named model.
func (h *Handler) modelReady(ctx context.Context, name string) (bool, error) {
	registry, err := h.modelRegistry(ctx)
	if err != nil {
		return false, err
	}
	for _, m := range registry.Models {
		if m.Model == name && m.Ready {
			return true, nil
		}
	}
	return false, nil
}

// mlModels handles GET /ml/models: versions, training dates and metrics of the served models.
func (h *Handler) mlModels(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if h.rules == nil {
		c.JSON(http.StatusOK, gin.H{"models": []any{}})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	raw, err := h.rules.Models(ctx)
	if err != nil {
		respond.Error(c, http.StatusBadGateway, "prediction_unavailable", predictionUnavailable)
		return
	}
	c.Data(http.StatusOK, "application/json; charset=utf-8", raw)
}

type inseminationPlan struct {
	AnimalID      string  `json:"animal_id"`
	BullID        string  `json:"bull_id"`
	Date          string  `json:"date"`
	Sexed         *bool   `json:"sexed"`
	Technician    *string `json:"technician"`
	HeatDetection *string `json:"heat_detection"`
}

func (h *Handler) validateInseminationPlan(body inseminationPlan) map[string]string {
	details := map[string]string{}
	if _, err := uuid.Parse(body.AnimalID); err != nil {
		details["animal_id"] = "Выберите животное"
	}
	if _, err := uuid.Parse(body.BullID); err != nil {
		details["bull_id"] = "Выберите быка"
	}
	day, err := time.Parse(time.DateOnly, body.Date)
	if err != nil || day.After(h.businessDate()) {
		details["date"] = "Укажите дату не позже даты учёта"
	}
	if body.HeatDetection != nil && *body.HeatDetection != "observation" && *body.HeatDetection != "synchronization" {
		details["heat_detection"] = "Проверьте способ выявления охоты"
	}
	if body.Technician != nil && len(*body.Technician) > 200 {
		details["technician"] = "Слишком длинное имя техника"
	}
	return details
}

// predictInsemination handles POST /predict/insemination: the chance for a chosen bull.
// The hint never records an insemination.
func (h *Handler) predictInsemination(c *gin.Context) {
	var body inseminationPlan
	if err := c.ShouldBindJSON(&body); err != nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный запрос прогноза")
		return
	}
	if details := h.validateInseminationPlan(body); len(details) > 0 {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте параметры прогноза", details)
		return
	}
	ctx := c.Request.Context()
	var animal model.Animal
	if err := h.db.WithContext(ctx).First(&animal, "id = ?", body.AnimalID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respond.Error(c, http.StatusNotFound, "not_found", "Животное не найдено")
		} else {
			respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось проверить животное")
		}
		return
	}
	if animal.BirthDate != nil && body.Date < formatDate(*animal.BirthDate) {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Дата раньше даты рождения животного",
			respond.Field("date", "Проверьте дату"))
		return
	}
	if animal.Sex != "female" || animal.Status != "in_herd" {
		respond.Error(c, http.StatusUnprocessableEntity, "invalid_state", "Прогноз доступен для самки в стаде")
		return
	}
	var bull struct{ Code, Name string }
	result := h.db.WithContext(ctx).Table("bulls").Select("code, name").Where("id = ?", body.BullID).Limit(1).Scan(&bull)
	if result.Error != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось проверить быка")
		return
	}
	if result.RowsAffected == 0 {
		respond.Error(c, http.StatusNotFound, "not_found", "Бык не найден")
		return
	}
	c.Header("Cache-Control", "no-store")
	if h.rules == nil {
		respond.Error(c, http.StatusServiceUnavailable, "model_not_ready", "Модель прогноза оплодотворения ещё не подключена")
		return
	}
	plan := mlclient.ConceptionPlan{Date: body.Date, Sexed: body.Sexed, Technician: body.Technician, HeatDetection: body.HeatDetection}
	if bull.Code != "" {
		plan.BullCode = &bull.Code
	}
	if bull.Name != "" {
		plan.BullName = &bull.Name
	}
	timeout, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, err := h.conceptionRequest(timeout, animal, plan)
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось подготовить данные для прогноза")
		return
	}
	prediction, err := h.rules.PredictConception(timeout, req)
	switch {
	case errors.Is(err, mlclient.ErrModelNotReady):
		respond.Error(c, http.StatusServiceUnavailable, "model_not_ready", "Модель прогноза оплодотворения ещё не подключена")
	case errors.Is(err, mlclient.ErrInvalidInput):
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Для этой даты или истории животного прогноз недоступен",
			respond.Field("date", "Модель проверена для осеменений с 01.01.2026"))
	case err != nil:
		h.log.Warn("insemination prediction failed", "request_id", c.GetString("request_id"), "error", err)
		respond.Error(c, http.StatusBadGateway, "prediction_unavailable", predictionUnavailable)
	default:
		c.JSON(http.StatusOK, prediction)
	}
}
