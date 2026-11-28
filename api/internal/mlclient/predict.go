package mlclient

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"strings"
	"time"
)

// ErrModelNotReady: no trained artifact, or it did not pass the serving gate.
var ErrModelNotReady = errors.New("model not ready")

// ErrInvalidInput: the ML service rejected the snapshot (e.g. date before the model period).
var ErrInvalidInput = errors.New("invalid prediction input")

type ConceptionAnimal struct {
	ID          string  `json:"id"`
	BirthDate   *string `json:"birth_date"`
	ArrivalDate *string `json:"arrival_date"`
	Breed       *string `json:"breed"`
}

// ConceptionPlan is the planned service. Nil fields are unknown to the caller and are
// averaged out by the model instead of being explained.
type ConceptionPlan struct {
	Date          string  `json:"date"`
	BullCode      *string `json:"bull_code,omitempty"`
	BullName      *string `json:"bull_name,omitempty"`
	Sexed         *bool   `json:"sexed,omitempty"`
	Technician    *string `json:"technician,omitempty"`
	HeatDetection *string `json:"heat_detection,omitempty"`
}

type ConceptionRequest struct {
	ContractVersion int              `json:"contract_version"`
	AsOf            string           `json:"as_of"`
	Animal          ConceptionAnimal `json:"animal"`
	Plan            ConceptionPlan   `json:"plan"`
	Events          []Event          `json:"events"`
}

type Factor struct {
	Text    string  `json:"text"`
	DeltaPP float64 `json:"delta_pp"`
}

// Prediction matches the public API contract (docs/PREDICTIONS_CONTRACT.md).
type Prediction struct {
	Score        float64  `json:"score"`
	HerdAvg      float64  `json:"herd_avg"`
	Factors      []Factor `json:"factors"`
	Model        string   `json:"model"`
	ModelVersion string   `json:"model_version"`
	ComputedAt   string   `json:"computed_at"`
	TargetDate   string   `json:"-"`
}

func (c *Client) call(ctx context.Context, method, path string, body any) (int, []byte, error) {
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return 0, nil, fmt.Errorf("encode ML request: %w", err)
		}
		if len(raw) > MaxBody {
			return 0, nil, errors.New("ML request exceeds size limit")
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, reader)
	if err != nil {
		return 0, nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	res, err := c.http.Do(req)
	if err != nil {
		return 0, nil, errors.New("ML service unavailable")
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, MaxBody+1))
	if err != nil || len(raw) > MaxBody {
		return 0, nil, errors.New("invalid ML response size")
	}
	return res.StatusCode, raw, nil
}

func (c *Client) PredictConception(ctx context.Context, request ConceptionRequest) (*Prediction, error) {
	status, raw, err := c.call(ctx, http.MethodPost, "/v1/predict/conception", request)
	if err != nil {
		return nil, err
	}
	switch status {
	case http.StatusOK:
	case http.StatusServiceUnavailable:
		var body struct{ Code string }
		if json.Unmarshal(raw, &body) == nil && body.Code == "model_not_ready" {
			return nil, ErrModelNotReady
		}
		return nil, fmt.Errorf("ML service status %d", status)
	case http.StatusUnprocessableEntity:
		return nil, ErrInvalidInput
	default:
		return nil, fmt.Errorf("ML service status %d", status)
	}
	var result struct {
		Prediction
		TargetDate string `json:"target_date"`
	}
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, errors.New("invalid ML response JSON")
	}
	result.Prediction.TargetDate = result.TargetDate
	if err := validatePrediction(request.Plan.Date, &result.Prediction); err != nil {
		return nil, err
	}
	if result.Prediction.Factors == nil {
		result.Prediction.Factors = []Factor{}
	}
	return &result.Prediction, nil
}

func probability(x float64) bool { return !math.IsNaN(x) && !math.IsInf(x, 0) && x >= 0 && x <= 1 }

func validatePrediction(date string, p *Prediction) error {
	if !probability(p.Score) || !probability(p.HerdAvg) || p.Model != "conception" || strings.TrimSpace(p.ModelVersion) == "" || p.TargetDate != date || len(p.Factors) > 10 {
		return errors.New("invalid prediction")
	}
	if _, err := time.Parse(time.RFC3339, p.ComputedAt); err != nil {
		return errors.New("invalid prediction time")
	}
	for _, f := range p.Factors {
		if strings.TrimSpace(f.Text) == "" || math.IsNaN(f.DeltaPP) || math.IsInf(f.DeltaPP, 0) || math.Abs(f.DeltaPP) > 100 {
			return errors.New("invalid prediction factor")
		}
	}
	return nil
}

// Models returns the ML service's model registry (metrics.json of each served model).
func (c *Client) Models(ctx context.Context) (json.RawMessage, error) {
	status, raw, err := c.call(ctx, http.MethodGet, "/v1/models", nil)
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("ML service status %d", status)
	}
	var check struct {
		Models []json.RawMessage `json:"models"`
	}
	if err := json.Unmarshal(raw, &check); err != nil || check.Models == nil {
		return nil, errors.New("invalid ML models response")
	}
	return raw, nil
}
