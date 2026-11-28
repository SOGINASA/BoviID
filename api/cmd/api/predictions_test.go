package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func predictionTestRouter(role string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(func(c *gin.Context) { c.Set("user", User{Role: role}); c.Next() })
	r.GET("/herd/predictions", require("disposal:read"), herdPredictions)
	r.GET("/animals/:id/predictions", require("repro:read"), animalPredictions)
	r.POST("/predict/insemination", require("repro:read"), predictInsemination)
	return r
}

func TestPredictionAccessDeniedBeforeDatabaseRead(t *testing.T) {
	router := predictionTestRouter("operator")
	for _, test := range []struct{ method, path string }{{"GET", "/herd/predictions"}, {"GET", "/animals/test/predictions"}, {"POST", "/predict/insemination"}} {
		res := httptest.NewRecorder()
		router.ServeHTTP(res, httptest.NewRequest(test.method, test.path, nil))
		if res.Code != http.StatusForbidden {
			t.Fatalf("%s: %d", test.path, res.Code)
		}
	}
}

func TestRiskGroupIsNotAnEmptyModelResult(t *testing.T) {
	old := asOfDate
	asOfDate = "2026-10-31"
	t.Cleanup(func() { asOfDate = old })
	router := predictionTestRouter("manager")
	res := httptest.NewRecorder()
	router.ServeHTTP(res, httptest.NewRequest("GET", "/herd/predictions?limit=5&offset=10", nil))
	if res.Code != 200 {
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
	if result.ModelsReady || result.Threshold != nil || result.Total != 0 || len(result.Items) != 0 || result.Limit != 5 || result.Offset != 10 {
		t.Fatal(res.Body.String())
	}
	if res.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("model availability cached")
	}
}

func TestPredictionRequestValidationBeforeModel(t *testing.T) {
	old := asOfDate
	asOfDate = "2026-10-31"
	t.Cleanup(func() { asOfDate = old })
	router := predictionTestRouter("zootech")
	for _, body := range []string{`{}`, `{"animal_id":"not-id","bull_id":"not-id","date":"2026-02-30"}`, `{"animal_id":"11111111-1111-4111-8111-111111111111","bull_id":"22222222-2222-4222-8222-222222222222","date":"2026-11-01"}`} {
		res := httptest.NewRecorder()
		req := httptest.NewRequest("POST", "/predict/insemination", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(res, req)
		if res.Code != 422 {
			t.Fatal(res.Code, res.Body.String())
		}
	}
}
