package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"time"

	"github.com/gin-gonic/gin"
)

// GET /public/models — what the landing page says about the models: target, training
// period, the out-of-time check against the herd average and the strongest factors.
// Only aggregate metrics leave the server; no animal is named.

type metricSet struct {
	N            int      `json:"n"`
	PositiveRate *float64 `json:"positive_rate"`
	ROCAUC       *float64 `json:"roc_auc"`
	Brier        *float64 `json:"brier"`
}

type modelCard struct {
	Model       string `json:"model"`
	Version     string `json:"model_version"`
	TrainedAt   string `json:"trained_at"`
	Algorithm   string `json:"algorithm"`
	Target      string `json:"target"`
	Validation  any    `json:"validation"`
	Ready       bool   `json:"ready_for_live_predictions"`
	Explanation string `json:"explanation_method"`
	Training    struct {
		N         int      `json:"n"`
		Animals   int      `json:"animals"`
		Dates     []string `json:"dates"`
		Snapshots []string `json:"snapshots"`
	} `json:"training"`
	TestPeriod *struct {
		N         int      `json:"n"`
		Animals   int      `json:"animals"`
		Snapshots []string `json:"snapshots"`
	} `json:"test_period"`
	Test        map[string]json.RawMessage `json:"test"`
	Development map[string]json.RawMessage `json:"development"`
	Importance  []struct {
		Label string  `json:"label"`
		PP    float64 `json:"mean_abs_pp"`
	} `json:"global_importance"`
}

func metric(m map[string]json.RawMessage, key string) *metricSet {
	raw, ok := m[key]
	if !ok {
		return nil
	}
	var s metricSet
	if json.Unmarshal(raw, &s) != nil || s.N == 0 {
		return nil
	}
	return &s
}

func period(dates []string) any {
	if len(dates) < 2 {
		return nil
	}
	return gin.H{"from": dates[0], "to": dates[len(dates)-1]}
}

// "rolling_time_folds_2024H1_2025H2" → 2024-01-01 … 2025-12-31.
var halfYearsRe = regexp.MustCompile(`(\d{4})H([12])_(\d{4})H([12])`)

func rollingPeriod(validation any) any {
	s, _ := validation.(string)
	m := halfYearsRe.FindStringSubmatch(s)
	if m == nil {
		return nil
	}
	from, to := m[1]+"-01-01", m[3]+"-06-30"
	if m[2] == "2" {
		from = m[1] + "-07-01"
	}
	if m[4] == "2" {
		to = m[3] + "-12-31"
	}
	return gin.H{"from": from, "to": to}
}

// summarizeModels turns the ML service registry into the public cards.
func summarizeModels(raw []byte) []gin.H {
	var reg struct {
		Models []modelCard `json:"models"`
	}
	if json.Unmarshal(raw, &reg) != nil {
		return []gin.H{}
	}
	out := []gin.H{}
	for _, m := range reg.Models {
		train := m.Training.Dates
		if len(train) == 0 {
			train = m.Training.Snapshots
		}
		var check, baseline *metricSet
		var checkKind string
		var checkPeriod any
		if model := metric(m.Test, "model"); model != nil {
			check, baseline, checkKind = model, metric(m.Test, "herd_rate"), "holdout"
			if m.TestPeriod != nil {
				checkPeriod = period(m.TestPeriod.Snapshots)
			}
		} else if model := metric(m.Development, "model"); model != nil {
			check, baseline, checkKind = model, metric(m.Development, "herd_rate"), "rolling"
			checkPeriod = rollingPeriod(m.Validation)
		}
		if check == nil {
			continue
		}
		factors := []string{}
		for i, f := range m.Importance {
			if i == 5 {
				break
			}
			factors = append(factors, f.Label)
		}
		out = append(out, gin.H{
			"model":         m.Model,
			"model_version": m.Version,
			"trained_at":    m.TrainedAt,
			"algorithm":     m.Algorithm,
			"target":        m.Target,
			"explanation":   m.Explanation,
			"ready":         m.Ready,
			"train":         gin.H{"n": m.Training.N, "animals": m.Training.Animals, "period": period(train)},
			"check":         gin.H{"kind": checkKind, "period": checkPeriod, "metrics": check},
			"baseline":      baseline,
			"factors":       factors,
		})
	}
	return out
}

func (h *Handler) publicModels(c *gin.Context) {
	c.Header("Cache-Control", "public, max-age=300")
	if h.rules == nil {
		c.JSON(http.StatusOK, gin.H{"models": []any{}})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	raw, err := h.rules.Models(ctx)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"models": []any{}, "unavailable": true})
		return
	}
	c.JSON(http.StatusOK, gin.H{"models": summarizeModels(raw)})
}
