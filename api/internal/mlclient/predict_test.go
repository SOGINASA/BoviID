package mlclient

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func predictServer(t *testing.T, status int, body string) *Client {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+strings.Repeat("t", 40) {
			w.WriteHeader(401)
			return
		}
		if r.URL.Path != "/v1/predict/conception" && r.URL.Path != "/v1/models" {
			w.WriteHeader(404)
			return
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)
	client, err := New(server.URL, strings.Repeat("t", 40))
	if err != nil {
		t.Fatal(err)
	}
	return client
}

var conceptionInput = ConceptionRequest{ContractVersion: 1, AsOf: "2026-10-31", Animal: ConceptionAnimal{ID: "a1"}, Plan: ConceptionPlan{Date: "2026-10-31"}, Events: []Event{}}

func TestPredictConceptionAcceptsContract(t *testing.T) {
	client := predictServer(t, 200, `{"score":0.31,"herd_avg":0.39,"factors":[{"feature":"sexed","text":"Сексированное семя","delta_pp":-3.5}],"model":"conception","model_version":"conception-v2-x","computed_at":"2026-11-28T10:00:00+00:00","target_date":"2026-10-31"}`)
	p, err := client.PredictConception(context.Background(), conceptionInput)
	if err != nil {
		t.Fatal(err)
	}
	if p.Score != 0.31 || p.HerdAvg != 0.39 || len(p.Factors) != 1 || p.Factors[0].DeltaPP != -3.5 {
		t.Fatalf("%+v", p)
	}
}

func TestPredictConceptionRejectsBadOutput(t *testing.T) {
	for _, body := range []string{
		`{"score":1.2,"herd_avg":0.39,"factors":[],"model":"conception","model_version":"v","computed_at":"2026-11-28T10:00:00+00:00","target_date":"2026-10-31"}`,
		`{"score":0.3,"herd_avg":0.39,"factors":[],"model":"conception","model_version":"v","computed_at":"2026-11-28T10:00:00+00:00","target_date":"2026-10-01"}`,
		`{"score":0.3,"herd_avg":0.39,"factors":[{"text":"","delta_pp":1}],"model":"conception","model_version":"v","computed_at":"2026-11-28T10:00:00+00:00","target_date":"2026-10-31"}`,
		`{"score":0.3,"herd_avg":0.39,"factors":[],"model":"conception","model_version":"v","computed_at":"yesterday","target_date":"2026-10-31"}`,
	} {
		if _, err := predictServer(t, 200, body).PredictConception(context.Background(), conceptionInput); err == nil {
			t.Fatal("accepted", body)
		}
	}
}

func TestPredictConceptionStatusMapping(t *testing.T) {
	if _, err := predictServer(t, 503, `{"code":"model_not_ready"}`).PredictConception(context.Background(), conceptionInput); !errors.Is(err, ErrModelNotReady) {
		t.Fatal(err)
	}
	if _, err := predictServer(t, 503, `{"code":"busy"}`).PredictConception(context.Background(), conceptionInput); err == nil || errors.Is(err, ErrModelNotReady) {
		t.Fatal(err)
	}
	if _, err := predictServer(t, 422, `{"code":"invalid_snapshot"}`).PredictConception(context.Background(), conceptionInput); !errors.Is(err, ErrInvalidInput) {
		t.Fatal(err)
	}
}

func TestModelsRegistry(t *testing.T) {
	raw, err := predictServer(t, 200, `{"models":[{"model":"conception","ready_for_live_predictions":true}]}`).Models(context.Background())
	if err != nil || !strings.Contains(string(raw), "conception") {
		t.Fatal(err, string(raw))
	}
	if _, err := predictServer(t, 200, `{"oops":1}`).Models(context.Background()); err == nil {
		t.Fatal("accepted registry without models")
	}
}
