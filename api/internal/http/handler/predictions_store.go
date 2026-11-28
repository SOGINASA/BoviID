package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// Precomputed predictions (table predictions): recomputed after an import, after an
// animal's events change and nightly. One worker goroutine serialises all recomputes.

const predictionChunk = 100

// batchEventTypes are the event types sent with a herd recompute (both models).
var batchEventTypes = []string{
	model.EventInsemination, model.EventCalving, model.EventMilkTest, model.EventTreatment, model.EventMovement,
}

type predictionWorker struct {
	// queue carries animal ids to refresh; nil means the whole herd.
	queue chan []string

	mu         sync.RWMutex
	cullCutoff *float64
}

// refreshPredictionsAsync queues one animal after its events changed. Never blocks a request.
func (h *Handler) refreshPredictionsAsync(animalID string) {
	if h.rules == nil || h.db == nil {
		return
	}
	select {
	case h.predictions.queue <- []string{animalID}:
	default:
		h.log.Warn("prediction refresh queue full", "animal_id", animalID)
	}
}

// StartPredictionWorker runs a full recompute at start when the business date has no rows,
// then nightly at 02:00 on the farm, plus the queued per-animal refreshes.
func (h *Handler) StartPredictionWorker() {
	if h.rules == nil {
		return
	}
	go func() {
		var n int64
		h.db.Model(&model.Prediction{}).Where("as_of = ?", h.asOf()).Count(&n)
		if n == 0 {
			h.runRecompute(nil)
		}
		loc, err := time.LoadLocation(farmTimezone)
		if err != nil {
			loc = time.UTC
		}
		for {
			now := time.Now().In(loc)
			next := time.Date(now.Year(), now.Month(), now.Day(), 2, 0, 0, 0, loc)
			if !next.After(now) {
				next = next.AddDate(0, 0, 1)
			}
			select {
			case ids := <-h.predictions.queue:
				h.runRecompute(ids)
			case <-time.After(time.Until(next)):
				h.runRecompute(nil)
			}
		}
	}()
}

func (h *Handler) runRecompute(ids []string) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()
	start := time.Now()
	count, err := h.recomputePredictions(ctx, ids)
	if err != nil {
		h.log.Warn("prediction recompute failed", "error", err, "animals", len(ids))
		return
	}
	h.log.Info("predictions recomputed", "animals", count, "duration_ms", time.Since(start).Milliseconds())
}

type predictionAnimal struct {
	ID          string
	BirthDate   *time.Time
	ArrivalDate *time.Time
	Breed       *string
	Phys        *string
}

// recomputePredictions scores in-herd females (all, or the given ids) and replaces their
// rows for the current business date. Returns the number of animals sent to the model.
func (h *Handler) recomputePredictions(ctx context.Context, ids []string) (int, error) {
	asOfText := h.asOf()
	asOf, err := time.Parse(time.DateOnly, asOfText)
	if err != nil {
		return 0, err
	}
	q := h.db.WithContext(ctx).Table("animals a").
		Select("a.id, a.birth_date, a.arrival_date, b.name AS breed, s.phys").
		Joins("LEFT JOIN breeds b ON b.id = a.breed_id").
		Joins("LEFT JOIN animal_state s ON s.animal_id = a.id").
		Where("a.sex = 'female' AND a.status = 'in_herd'")
	if ids != nil {
		q = q.Where("a.id IN ?", ids)
	}
	var animals []predictionAnimal
	if err := q.Order("a.id").Scan(&animals).Error; err != nil {
		return 0, err
	}
	if ids != nil && len(animals) == 0 {
		// The animal left the herd: drop its current rows so it leaves the risk group.
		return 0, h.db.WithContext(ctx).Where("animal_id IN ? AND as_of = ?", ids, asOfText).Delete(&model.Prediction{}).Error
	}
	for start := 0; start < len(animals); start += predictionChunk {
		chunk := animals[start:min(start+predictionChunk, len(animals))]
		if err := h.recomputeChunk(ctx, chunk, asOfText, asOf); err != nil {
			return start, err
		}
	}
	return len(animals), nil
}

func (h *Handler) recomputeChunk(ctx context.Context, chunk []predictionAnimal, asOfText string, asOf time.Time) error {
	req := mlclient.BatchRequest{ContractVersion: mlclient.ContractVersion, AsOf: asOfText, Events: []mlclient.Event{}}
	ids := make([]string, 0, len(chunk))
	for _, a := range chunk {
		ids = append(ids, a.ID)
		req.Animals = append(req.Animals, mlclient.BatchAnimal{
			ID: a.ID, BirthDate: optionalDate(a.BirthDate), ArrivalDate: optionalDate(a.ArrivalDate), Breed: a.Breed,
			Conception: a.Phys == nil || *a.Phys != "pregnant", CullRisk: true,
		})
	}
	var events []model.Event
	err := h.db.WithContext(ctx).Select("id, animal_id, type, event_date, payload, match_confidence").
		Where("animal_id IN ? AND type IN ? AND event_date <= ? AND deleted_at IS NULL", ids, batchEventTypes, asOfText).
		Order("animal_id, event_date, id").Find(&events).Error
	if err != nil {
		return err
	}
	for _, e := range events {
		req.Events = append(req.Events, toMLEvent(e))
	}
	result, err := h.rules.PredictBatch(ctx, req)
	if err != nil {
		return err
	}
	if result.CullThreshold != nil {
		h.predictions.mu.Lock()
		h.predictions.cullCutoff = result.CullThreshold
		h.predictions.mu.Unlock()
	}
	rows := []model.Prediction{}
	for id, r := range result.Results {
		for name, p := range map[string]*mlclient.Prediction{"conception": r.Conception, "cull_risk_90d": r.CullRisk} {
			if p == nil {
				continue
			}
			factors, _ := json.Marshal(p.Factors)
			computed, err := time.Parse(time.RFC3339, p.ComputedAt)
			if err != nil {
				return err
			}
			herd, target := p.HerdAvg, asOfText
			rows = append(rows, model.Prediction{
				ID: uuid.NewString(), AnimalID: id, Model: name, ModelVersion: p.ModelVersion, TargetRef: &target,
				Score: p.Score, Factors: datatypes.JSON(factors), ComputedAt: computed, HerdAvg: &herd, AsOf: &asOf,
			})
		}
	}
	return h.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("animal_id IN ? AND as_of = ?", ids, asOfText).Delete(&model.Prediction{}).Error; err != nil {
			return err
		}
		if len(rows) == 0 {
			return nil
		}
		return tx.CreateInBatches(rows, 500).Error
	})
}

func predictionDTO(r model.Prediction) gin.H {
	var factors []mlclient.Factor
	_ = json.Unmarshal(r.Factors, &factors)
	if factors == nil {
		factors = []mlclient.Factor{}
	}
	herd := 0.0
	if r.HerdAvg != nil {
		herd = *r.HerdAvg
	}
	return gin.H{
		"score": r.Score, "herd_avg": herd, "factors": factors, "model": r.Model, "model_version": r.ModelVersion,
		"computed_at": r.ComputedAt.UTC().Format(time.RFC3339),
	}
}

func (h *Handler) storedPrediction(ctx context.Context, animalID, name string) (*model.Prediction, error) {
	var row model.Prediction
	err := h.db.WithContext(ctx).Where("animal_id = ? AND model = ? AND as_of = ?", animalID, name, h.asOf()).
		Order("computed_at DESC").First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// cullThreshold is cached from the last batch, otherwise read from the served model's metrics.
func (h *Handler) cullThreshold(ctx context.Context) (*float64, error) {
	h.predictions.mu.RLock()
	cached := h.predictions.cullCutoff
	h.predictions.mu.RUnlock()
	if cached != nil {
		return cached, nil
	}
	registry, err := h.modelRegistry(ctx)
	if err != nil {
		return nil, err
	}
	for _, m := range registry.Models {
		if m.Model == "cull_risk_90d" && m.Ready && m.Threshold.Value != nil {
			return m.Threshold.Value, nil
		}
	}
	return nil, nil
}

// herdPredictions handles GET /herd/predictions: the 90-day cull risk group.
func (h *Handler) herdPredictions(c *gin.Context) {
	limit, offset := parsePage(c)
	asOf := h.asOf()
	c.Header("Cache-Control", "no-store")
	notReady := gin.H{"models_ready": false, "as_of": asOf, "threshold": nil, "total": 0, "limit": limit, "offset": offset, "items": []any{}}
	if h.rules == nil {
		c.JSON(http.StatusOK, notReady)
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	threshold, err := h.cullThreshold(ctx)
	if err != nil {
		respond.Error(c, http.StatusBadGateway, "prediction_unavailable", predictionUnavailable)
		return
	}
	if threshold == nil {
		c.JSON(http.StatusOK, notReady)
		return
	}
	base := h.db.WithContext(ctx).Table("predictions p").
		Joins("JOIN animals a ON a.id = p.animal_id AND a.status = 'in_herd'").
		Where("p.model = 'cull_risk_90d' AND p.as_of = ?", asOf)
	var computed int64
	if err := base.Session(&gorm.Session{}).Count(&computed).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить группу риска")
		return
	}
	if computed == 0 {
		respond.Error(c, http.StatusServiceUnavailable, "predictions_pending", "Прогнозы по стаду пересчитываются. Повторите через минуту")
		return
	}
	risky := base.Session(&gorm.Session{}).Where("p.score >= ?", *threshold)
	var total int64
	if err := risky.Session(&gorm.Session{}).Count(&total).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить группу риска")
		return
	}
	var rows []model.Prediction
	err = risky.Session(&gorm.Session{}).Select("p.*").Order("p.score DESC, p.animal_id").
		Limit(limit).Offset(offset).Scan(&rows).Error
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить группу риска")
		return
	}
	items := make([]gin.H, 0, len(rows))
	for _, r := range rows {
		var a model.Animal
		if err := h.db.WithContext(ctx).First(&a, "id = ?", r.AnimalID).Error; err != nil {
			continue
		}
		items = append(items, gin.H{
			"animal_id": a.ID, "inv": h.inventoryNumber(a.ID, h.businessDate()), "name": a.Name,
			"group": h.groupName(h.stateFor(a.ID).GroupID), "prediction": predictionDTO(r),
		})
	}
	c.JSON(http.StatusOK, gin.H{
		"models_ready": true, "as_of": asOf, "threshold": *threshold, "total": total,
		"limit": limit, "offset": offset, "items": items,
	})
}

// recomputeNow handles POST /ml/recompute: a manual full recompute (e.g. after loading data).
func (h *Handler) recomputeNow(c *gin.Context) {
	if h.rules == nil {
		respond.Error(c, http.StatusServiceUnavailable, "model_not_ready", "Сервис прогнозов не настроен")
		return
	}
	select {
	case h.predictions.queue <- nil:
		c.JSON(http.StatusAccepted, gin.H{"message": "Пересчёт прогнозов по стаду запущен"})
	default:
		respond.Error(c, http.StatusServiceUnavailable, "busy", "Очередь пересчёта занята. Повторите позже")
	}
}
