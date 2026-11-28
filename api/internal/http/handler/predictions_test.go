package handler

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/boviid/boviid/api/internal/config"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

func predictionTestRouter(role string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	h := New(nil, config.Config{}, "2026-10-31", slog.New(slog.NewTextHandler(io.Discard, nil)), Docs{}, nil)
	r := gin.New()
	r.Use(func(c *gin.Context) { middleware.SetUser(c, model.User{Role: role}); c.Next() })
	require := middleware.Require
	r.GET("/herd/predictions", require("disposal:read"), h.herdPredictions)
	r.GET("/animals/:id/predictions", require("repro:read"), h.animalPredictions)
	r.POST("/predict/insemination", require("repro:read"), h.predictInsemination)
	return r
}

func TestPredictionAccessDeniedBeforeDatabaseRead(t *testing.T) {
	router := predictionTestRouter("operator")
	for _, test := range []struct{ method, path string }{
		{"GET", "/herd/predictions"}, {"GET", "/animals/test/predictions"}, {"POST", "/predict/insemination"},
	} {
		res := httptest.NewRecorder()
		router.ServeHTTP(res, httptest.NewRequest(test.method, test.path, nil))
		if res.Code != http.StatusForbidden {
			t.Fatalf("%s: %d", test.path, res.Code)
		}
	}
}

func TestRiskGroupIsNotAnEmptyModelResult(t *testing.T) {
	router := predictionTestRouter("manager")
	res := httptest.NewRecorder()
	router.ServeHTTP(res, httptest.NewRequest("GET", "/herd/predictions?limit=5&offset=10", nil))
	if res.Code != http.StatusOK {
		t.Fatal(res.Code)
	}
	var result struct {
		ModelsReady bool `json:"models_ready"`
		Threshold   *float64
		Total       int
		Limit       int
		Offset      int
		Items       []any
	}
	if err := json.Unmarshal(res.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.ModelsReady || result.Threshold != nil || result.Total != 0 || len(result.Items) != 0 ||
		result.Limit != 5 || result.Offset != 10 {
		t.Fatal(res.Body.String())
	}
	if res.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("model availability cached")
	}
}

func TestPredictionRequestValidationBeforeModel(t *testing.T) {
	router := predictionTestRouter("zootech")
	for _, body := range []string{
		`{}`,
		`{"animal_id":"not-id","bull_id":"not-id","date":"2026-02-30"}`,
		`{"animal_id":"11111111-1111-4111-8111-111111111111","bull_id":"22222222-2222-4222-8222-222222222222","date":"2026-11-01"}`,
	} {
		res := httptest.NewRecorder()
		req := httptest.NewRequest("POST", "/predict/insemination", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(res, req)
		if res.Code != http.StatusUnprocessableEntity {
			t.Fatal(res.Code, res.Body.String())
		}
	}
}

// The ML loader upserts the batch Go created; both must derive the same UUID
// (ml/boviid_ml/dbload.py: uid("batch", sha256)).
func TestImportBatchIDMatchesLoader(t *testing.T) {
	got := importBatchID("b158e3cda4f72cceafa2e156dacb2e693b0750795372cba6e1d848e024b7edbe")
	if got != "7e8f63a8-5f4d-593b-a330-53ec7f82ec76" {
		t.Fatal(got)
	}
}

func TestSheetTotals(t *testing.T) {
	totals := sheetTotals([]any{
		map[string]any{"rows": 10.0, "accepted": 6.0, "fixed": 2.0, "review": 2.0, "rejected": 0.0},
		map[string]any{"rows": 5.0, "accepted": 5.0},
	})
	if totals["rows"] != 15.0 || totals["accepted"] != 11.0 || totals["review"] != 2.0 {
		t.Fatal(totals)
	}
}
