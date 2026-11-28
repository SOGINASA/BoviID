package mlclient

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const testToken = "test-only-token-0123456789abcdef012345"

func emptySnapshot() Snapshot {
	return Snapshot{ContractVersion: 1, AsOf: "2026-10-31", Animals: []Animal{}, Events: []Event{}}
}
func emptyResult() Result {
	return Result{ContractVersion: 1, AsOf: "2026-10-31", SignalsVersion: "1.0.1", WorkflowVersion: "1.0.0", Signals: []Signal{}, TaskProposals: []map[string]any{}}
}

func TestClientPostsVersionedSnapshotAndToken(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/evaluate" || r.Method != "POST" || r.Header.Get("Authorization") != "Bearer "+testToken || r.Header.Get("Content-Type") != "application/json" {
			t.Error("incorrect request")
		}
		var in Snapshot
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.ContractVersion != 1 || in.AsOf != "2026-10-31" {
			t.Error("incorrect snapshot")
		}
		json.NewEncoder(w).Encode(emptyResult())
	}))
	defer server.Close()
	client, err := New(server.URL, testToken)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := client.Evaluate(context.Background(), emptySnapshot()); err != nil {
		t.Fatal(err)
	}
}

func TestClientRejectsUnavailableMalformedAndIncompatibleResponses(t *testing.T) {
	for _, test := range []struct {
		name   string
		status int
		body   string
	}{
		{"unavailable", 503, `{"message":"sensitive diagnostic"}`},
		{"malformed", 200, `{`},
		{"wrong_version", 200, `{"contract_version":2}`},
		{"wrong_date", 200, `{"contract_version":1,"as_of":"2026-01-01","signals_version":"1","workflow_version":"1"}`},
		{"oversize", 200, strings.Repeat(" ", MaxBody+1)},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(test.status); w.Write([]byte(test.body)) }))
			defer server.Close()
			client, _ := New(server.URL, testToken)
			_, err := client.Evaluate(context.Background(), emptySnapshot())
			if err == nil {
				t.Fatal("expected error")
			}
			if strings.Contains(err.Error(), "sensitive diagnostic") {
				t.Fatal("response leaked")
			}
		})
	}
}

func TestClientDoesNotForwardTokenOnRedirect(t *testing.T) {
	called := false
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { called = true }))
	defer other.Close()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, other.URL, 307) }))
	defer server.Close()
	client, _ := New(server.URL, testToken)
	if _, err := client.Evaluate(context.Background(), emptySnapshot()); err == nil {
		t.Fatal("redirect accepted")
	}
	if called {
		t.Fatal("redirect followed")
	}
}

func TestClientHonorsCancellation(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { <-r.Context().Done() }))
	defer server.Close()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	client, _ := New(server.URL, testToken)
	start := time.Now()
	if _, err := client.Evaluate(ctx, emptySnapshot()); err == nil {
		t.Fatal("cancelled request succeeded")
	}
	if time.Since(start) > time.Second {
		t.Fatal("cancellation ignored")
	}
}

func TestClientValidatesCompleteSignalSetAndEvidence(t *testing.T) {
	input := emptySnapshot()
	input.Animals = []Animal{{ID: "a1"}}
	input.Events = []Event{{ID: "m1", AnimalID: "a1"}}
	valid := emptyResult()
	for _, rule := range []string{"high_scc", "pregnancy_check", "repeat_breeders", "expected_calving"} {
		valid.Signals = append(valid.Signals, Signal{AnimalID: "a1", Rule: rule, AsOf: input.AsOf, State: "insufficient_data", ReasonCodes: []string{"missing"}})
	}
	if err := validateResult(input, &valid); err != nil {
		t.Fatal(err)
	}
	for _, mutate := range []func(*Result){
		func(r *Result) { r.Signals = r.Signals[:3] },
		func(r *Result) { r.Signals[0].AnimalID = "other" },
		func(r *Result) { r.Signals[0].EvidenceIDs = []string{"unknown"} },
		func(r *Result) { r.Signals[0].RequiresAttention = true },
		func(r *Result) { r.TasksPersisted = true },
	} {
		bad := valid
		bad.Signals = append([]Signal{}, valid.Signals...)
		mutate(&bad)
		if err := validateResult(input, &bad); err == nil {
			t.Fatal("invalid result accepted")
		}
	}
}

func TestClientRejectsUnsafeConfiguration(t *testing.T) {
	for _, url := range []string{"file:///tmp/test", "http://user:pass@localhost", "http://localhost?token=foo", "http://localhost#fragment", ""} {
		if _, err := New(url, testToken); err == nil {
			t.Fatalf("accepted %s", url)
		}
	}
	if _, err := New("http://127.0.0.1", "short"); err == nil {
		t.Fatal("accepted short token")
	}
}
