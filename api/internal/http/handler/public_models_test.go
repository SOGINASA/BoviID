package handler

import (
	"testing"

	"github.com/gin-gonic/gin"
)

func TestSummarizeModelsPrefersHoldoutAndKeepsBaseline(t *testing.T) {
	raw := []byte(`{"models":[
		{"model":"a","target":"t","training":{"n":10,"animals":3,"snapshots":["2022-01-01","2024-01-01"]},
		 "test_period":{"n":5,"snapshots":["2025-01-01","2025-06-01"]},
		 "test":{"model":{"n":5,"roc_auc":0.8,"brier":0.1},"herd_rate":{"n":5,"roc_auc":0.5,"brier":0.2}},
		 "global_importance":[{"label":"x","mean_abs_pp":2},{"label":"y","mean_abs_pp":1}]},
		{"model":"b","training":{"n":4,"dates":["2022-01-01","2023-01-01"]},
		 "development":{"model":{"n":4,"roc_auc":0.6},"herd_rate":{"n":4,"roc_auc":0.5}}},
		{"model":"c","training":{"n":1}}
	]}`)
	got := summarizeModels(raw)
	if len(got) != 2 {
		t.Fatalf("want 2 cards (model without a check is skipped), got %d", len(got))
	}
	if got[0]["check"].(gin.H)["kind"] != "holdout" || got[1]["check"].(gin.H)["kind"] != "rolling" {
		t.Fatalf("check kinds: %v / %v", got[0]["check"], got[1]["check"])
	}
	if b := got[0]["baseline"].(*metricSet); b == nil || *b.ROCAUC != 0.5 {
		t.Fatalf("baseline lost: %v", got[0]["baseline"])
	}
	if f := got[0]["factors"].([]string); len(f) != 2 || f[0] != "x" {
		t.Fatalf("factors: %v", f)
	}
}
