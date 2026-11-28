package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// Precomputed predictions (spec: table predictions, recomputed after import, after an
// animal's new events and nightly). One worker goroutine serialises all recomputes.

const predictionChunk = 100

type PredictionRow struct {
	ID           string `gorm:"primaryKey;type:uuid"`
	AnimalID     string `gorm:"type:uuid"`
	Model        string
	ModelVersion string
	TargetRef    *string
	Score        float64
	Factors      datatypes.JSON
	ComputedAt   time.Time
	HerdAvg      *float64
	AsOf         *time.Time
}

func (PredictionRow) TableName() string { return "predictions" }

var (
	refreshQueue = make(chan []string, 256)
	cullMu       sync.RWMutex
	cullCutoff   *float64
)

// refreshPredictionsAsync queues one animal (after its events changed). Never blocks a request.
func refreshPredictionsAsync(animalID string) {
	if rulesClient == nil {
		return
	}
	select {
	case refreshQueue <- []string{animalID}:
	default:
		logger.Warn("prediction refresh queue full", "animal_id", animalID)
	}
}

// startPredictionWorker: full recompute at start if the as-of date has no rows, nightly at
// 02:00 Asia/Qyzylorda, and per-animal refreshes from the queue.
func startPredictionWorker() {
	if rulesClient == nil {
		return
	}
	go func() {
		var n int64
		database.Model(&PredictionRow{}).Where("as_of = ?", asOfDate).Count(&n)
		if n == 0 {
			runRecompute(nil)
		}
		loc, err := time.LoadLocation("Asia/Qyzylorda")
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
			case ids := <-refreshQueue:
				runRecompute(ids)
			case <-time.After(time.Until(next)):
				runRecompute(nil)
			}
		}
	}()
}

func runRecompute(ids []string) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()
	start := time.Now()
	count, err := recomputePredictions(ctx, ids)
	if err != nil {
		logger.Warn("prediction recompute failed", "error", err, "animals", len(ids))
		return
	}
	logger.Info("predictions recomputed", "animals", count, "duration_ms", time.Since(start).Milliseconds())
}

// recomputePredictions scores in-herd females (all, or the given ids) and replaces their
// rows for the current as-of date. Returns the number of animals sent to the model.
func recomputePredictions(ctx context.Context, ids []string) (int, error) {
	type row struct {
		ID          string
		BirthDate   *time.Time
		ArrivalDate *time.Time
		Breed       *string
		Phys        *string
	}
	q := database.WithContext(ctx).Table("animals a").
		Select("a.id, a.birth_date, a.arrival_date, b.name AS breed, s.phys").
		Joins("LEFT JOIN breeds b ON b.id = a.breed_id").Joins("LEFT JOIN animal_state s ON s.animal_id = a.id").
		Where("a.sex = 'female' AND a.status = 'in_herd'")
	if ids != nil {
		q = q.Where("a.id IN ?", ids)
	}
	var animals []row
	if err := q.Order("a.id").Scan(&animals).Error; err != nil {
		return 0, err
	}
	if ids != nil && len(animals) == 0 {
		// Animal left the herd: drop its current rows so it disappears from the risk group.
		return 0, database.WithContext(ctx).Where("animal_id IN ? AND as_of = ?", ids, asOfDate).Delete(&PredictionRow{}).Error
	}
	asOf, err := time.Parse("2006-01-02", asOfDate)
	if err != nil {
		return 0, err
	}
	day := func(t *time.Time) *string {
		if t == nil {
			return nil
		}
		s := t.Format("2006-01-02")
		return &s
	}
	for startIdx := 0; startIdx < len(animals); startIdx += predictionChunk {
		chunk := animals[startIdx:min(startIdx+predictionChunk, len(animals))]
		req := mlclient.BatchRequest{ContractVersion: mlclient.ContractVersion, AsOf: asOfDate, Events: []mlclient.Event{}}
		chunkIDs := make([]string, 0, len(chunk))
		for _, a := range chunk {
			chunkIDs = append(chunkIDs, a.ID)
			req.Animals = append(req.Animals, mlclient.BatchAnimal{ID: a.ID, BirthDate: day(a.BirthDate), ArrivalDate: day(a.ArrivalDate),
				Breed: a.Breed, Conception: a.Phys == nil || *a.Phys != "pregnant", CullRisk: true})
		}
		var events []Event
		if err := database.WithContext(ctx).Select("id,animal_id,type,event_date,payload,match_confidence").
			Where("animal_id IN ? AND type IN ? AND event_date <= ? AND deleted_at IS NULL", chunkIDs,
				[]string{"insemination", "calving", "milk_test", "treatment", "movement"}, asOfDate).
			Order("animal_id,event_date,id").Find(&events).Error; err != nil {
			return 0, err
		}
		for _, e := range events {
			payload := json.RawMessage(e.Payload)
			if len(payload) == 0 {
				payload = json.RawMessage(`{}`)
			}
			req.Events = append(req.Events, mlclient.Event{ID: e.ID, AnimalID: e.AnimalID, Type: e.Type, EventDate: e.EventDate.Format("2006-01-02"), Payload: payload, ReviewRequired: e.MatchConfidence == "inferred"})
		}
		result, err := rulesClient.PredictBatch(ctx, req)
		if err != nil {
			return startIdx, err
		}
		if result.CullThreshold != nil {
			cullMu.Lock()
			cullCutoff = result.CullThreshold
			cullMu.Unlock()
		}
		rows := []PredictionRow{}
		for id, r := range result.Results {
			for model, p := range map[string]*mlclient.Prediction{"conception": r.Conception, "cull_risk_90d": r.CullRisk} {
				if p == nil {
					continue
				}
				factors, _ := json.Marshal(p.Factors)
				computed, err := time.Parse(time.RFC3339, p.ComputedAt)
				if err != nil {
					return startIdx, err
				}
				herd := p.HerdAvg
				target := asOfDate
				rows = append(rows, PredictionRow{ID: uuid.NewString(), AnimalID: id, Model: model, ModelVersion: p.ModelVersion,
					TargetRef: &target, Score: p.Score, Factors: datatypes.JSON(factors), ComputedAt: computed, HerdAvg: &herd, AsOf: &asOf})
			}
		}
		if err := database.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			if err := tx.Where("animal_id IN ? AND as_of = ?", chunkIDs, asOfDate).Delete(&PredictionRow{}).Error; err != nil {
				return err
			}
			if len(rows) == 0 {
				return nil
			}
			return tx.CreateInBatches(rows, 500).Error
		}); err != nil {
			return startIdx, err
		}
	}
	return len(animals), nil
}

func (r PredictionRow) dto() gin.H {
	var factors []mlclient.Factor
	_ = json.Unmarshal(r.Factors, &factors)
	if factors == nil {
		factors = []mlclient.Factor{}
	}
	herd := 0.0
	if r.HerdAvg != nil {
		herd = *r.HerdAvg
	}
	return gin.H{"score": r.Score, "herd_avg": herd, "factors": factors, "model": r.Model, "model_version": r.ModelVersion,
		"computed_at": r.ComputedAt.UTC().Format(time.RFC3339)}
}

func storedPrediction(ctx context.Context, animalID, model string) (*PredictionRow, error) {
	var row PredictionRow
	err := database.WithContext(ctx).Where("animal_id = ? AND model = ? AND as_of = ?", animalID, model, asOfDate).
		Order("computed_at DESC").First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &row, err
}

// cullThreshold: cached from the last batch, otherwise from the served model's metrics.
func cullThreshold(ctx context.Context) (*float64, error) {
	cullMu.RLock()
	cached := cullCutoff
	cullMu.RUnlock()
	if cached != nil {
		return cached, nil
	}
	raw, err := rulesClient.Models(ctx)
	if err != nil {
		return nil, err
	}
	var registry struct {
		Models []struct {
			Model     string `json:"model"`
			Ready     bool   `json:"ready_for_live_predictions"`
			Threshold struct {
				Value *float64 `json:"value"`
			} `json:"threshold"`
		} `json:"models"`
	}
	if err := json.Unmarshal(raw, &registry); err != nil {
		return nil, err
	}
	for _, m := range registry.Models {
		if m.Model == "cull_risk_90d" && m.Ready && m.Threshold.Value != nil {
			return m.Threshold.Value, nil
		}
	}
	return nil, nil
}

func herdPredictions(c *gin.Context) {
	limit, offset := parsePage(c)
	c.Header("Cache-Control", "no-store")
	notReady := gin.H{"models_ready": false, "as_of": asOfDate, "threshold": nil, "total": 0, "limit": limit, "offset": offset, "items": []any{}}
	if rulesClient == nil {
		c.JSON(http.StatusOK, notReady)
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	threshold, err := cullThreshold(ctx)
	if err != nil {
		fail(c, http.StatusBadGateway, "prediction_unavailable", "Сервис прогнозов недоступен. Повторите позже")
		return
	}
	if threshold == nil {
		c.JSON(http.StatusOK, notReady)
		return
	}
	base := database.WithContext(ctx).Table("predictions p").Joins("JOIN animals a ON a.id = p.animal_id AND a.status = 'in_herd'").
		Where("p.model = 'cull_risk_90d' AND p.as_of = ?", asOfDate)
	var computed int64
	if err := base.Session(&gorm.Session{}).Count(&computed).Error; err != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось загрузить группу риска")
		return
	}
	if computed == 0 {
		fail(c, http.StatusServiceUnavailable, "predictions_pending", "Прогнозы по стаду пересчитываются. Повторите через минуту")
		return
	}
	risky := base.Session(&gorm.Session{}).Where("p.score >= ?", *threshold)
	var total int64
	var rows []PredictionRow
	if err := risky.Session(&gorm.Session{}).Count(&total).Error; err != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось загрузить группу риска")
		return
	}
	if err := risky.Session(&gorm.Session{}).Select("p.*").Order("p.score DESC, p.animal_id").Limit(limit).Offset(offset).Scan(&rows).Error; err != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось загрузить группу риска")
		return
	}
	items := make([]gin.H, 0, len(rows))
	for _, r := range rows {
		var a Animal
		if err := database.WithContext(ctx).First(&a, "id = ?", r.AnimalID).Error; err != nil {
			continue
		}
		var inv any
		if text, ok := activeIdentifier(a.ID, "inventory", businessDate()); ok {
			if n, err := strconv.Atoi(text); err == nil {
				inv = n
			}
		}
		items = append(items, gin.H{"animal_id": a.ID, "inv": inv, "name": a.Name, "group": groupName(stateFor(a.ID).GroupID), "prediction": r.dto()})
	}
	c.JSON(http.StatusOK, gin.H{"models_ready": true, "as_of": asOfDate, "threshold": *threshold, "total": total, "limit": limit, "offset": offset, "items": items})
}

// POST /ml/recompute — manual full recompute (e.g. right after loading data).
func recomputeNow(c *gin.Context) {
	if rulesClient == nil {
		fail(c, http.StatusServiceUnavailable, "model_not_ready", "Сервис прогнозов не настроен")
		return
	}
	select {
	case refreshQueue <- nil:
		c.JSON(http.StatusAccepted, gin.H{"message": "Пересчёт прогнозов по стаду запущен"})
	default:
		fail(c, http.StatusServiceUnavailable, "busy", "Очередь пересчёта занята. Повторите позже")
	}
}
