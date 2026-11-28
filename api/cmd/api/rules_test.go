package main

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/gin-gonic/gin"
)

func pythonClient(t *testing.T) *mlclient.Client {
	t.Helper()
	python, err := exec.LookPath("python")
	if err != nil {
		python, err = exec.LookPath("python3")
	}
	if err != nil {
		t.Skip("Python required for cross-language test")
	}
	_, source, _, _ := runtime.Caller(0)
	directory := filepath.Clean(filepath.Join(filepath.Dir(source), "..", "..", "..", "ml"))
	ctx, cancel := context.WithCancel(context.Background())
	cmd := exec.CommandContext(ctx, python, "-u", "-c", `from boviid_ml.service import make_server; s=make_server('127.0.0.1',0,'integration-test-token-0123456789abcdef'); print(s.server_port,flush=True); s.serve_forever()`)
	cmd.Dir = directory
	cmd.Stderr = os.Stderr
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		cancel()
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		cancel()
		t.Fatal(err)
	}
	t.Cleanup(func() { cancel(); cmd.Wait() })
	ready := make(chan string, 1)
	go func() {
		scanner := bufio.NewScanner(stdout)
		if scanner.Scan() {
			ready <- scanner.Text()
		} else {
			ready <- ""
		}
	}()
	var port string
	select {
	case port = <-ready:
	case <-time.After(10 * time.Second):
		t.Fatal("Python service startup timeout")
	}
	if port == "" {
		t.Fatal("Python service failed")
	}
	client, err := mlclient.New("http://127.0.0.1:"+port, "integration-test-token-0123456789abcdef")
	if err != nil {
		t.Fatal(err)
	}
	return client
}

func TestGoPythonSignalsAndTodayRoleFiltering(t *testing.T) {
	client := pythonClient(t)
	input := mlclient.Snapshot{ContractVersion: 1, AsOf: "2026-10-31", Animals: []mlclient.Animal{{ID: "a1"}}, Events: []mlclient.Event{
		{ID: "m1", AnimalID: "a1", Type: "milk_test", EventDate: "2026-09-20", Payload: json.RawMessage(`{"scc_k":250,"dim":30}`)},
		{ID: "m2", AnimalID: "a1", Type: "milk_test", EventDate: "2026-10-20", Payload: json.RawMessage(`{"scc_k":300,"dim":60}`)},
		{ID: "i1", AnimalID: "a1", Type: "insemination", EventDate: "2026-09-20", Payload: json.RawMessage(`{}`)},
	}}
	result, err := client.Evaluate(context.Background(), input)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Signals) != 4 || len(result.TaskProposals) != 2 || result.TasksPersisted {
		t.Fatalf("unexpected result: %+v", result)
	}
	oldAsOf := asOfDate
	asOfDate = input.AsOf
	t.Cleanup(func() { asOfDate = oldAsOf })
	snapshot := &rulesSnapshot{Input: input, Animals: []ruleAnimal{{ID: "a1", Inventory: "1"}}, Overdue: map[string][]string{}}
	filterRulesResult(result, User{Role: "vet"})
	lists := rulesTodayLists(snapshot, result, User{Role: "vet"})
	counts := map[string]int{}
	for _, list := range lists {
		counts[list["key"].(string)] = list["total"].(int)
	}
	if counts["high_scc"] != 1 || counts["preg_check"] != 1 {
		t.Fatalf("signals missing from today: %v", counts)
	}
	filterRulesResult(result, User{Role: "operator"})
	for _, s := range result.Signals {
		if s.Rule != "expected_calving" {
			t.Fatal("private signal leaked")
		}
	}
	if len(result.TaskProposals) != 0 {
		t.Fatal("private task leaked")
	}
	if result.MilkState != "not_connected_actual_administrations_and_clearance_required" {
		t.Fatal("unexpected milk clearance")
	}
}

func TestNoServiceIsExplicitlyUnavailable(t *testing.T) {
	old := rulesClient
	rulesClient = nil
	t.Cleanup(func() { rulesClient = old })
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/signals", signalProposals)
	res := httptest.NewRecorder()
	r.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/signals", nil))
	if res.Code != 503 || !strings.Contains(res.Body.String(), "rules_unavailable") {
		t.Fatal(res.Code, res.Body.String())
	}
}

func TestMixedReviewTaskDoesNotLeakPrivateContext(t *testing.T) {
	result := &mlclient.Result{Signals: []mlclient.Signal{{AnimalID: "a1", Rule: "expected_calving"}, {AnimalID: "a1", Rule: "high_scc"}}, TaskProposals: []map[string]any{{"animal_id": "a1", "source_rules": []any{"expected_calving", "high_scc"}}}}
	filterRulesResult(result, User{Role: "operator"})
	if len(result.Signals) != 1 || len(result.TaskProposals) != 0 {
		t.Fatal("mixed private context leaked")
	}
}

func TestConfigureRulesRequiresSeparateToken(t *testing.T) {
	old := rulesClient
	t.Cleanup(func() { rulesClient = old })
	t.Setenv("ML_SERVICE_URL", "http://127.0.0.1:8090")
	t.Setenv("ML_SERVICE_TOKEN", "")
	t.Setenv("JWT_SECRET", "test-jwt-secret-must-not-be-used-for-rules")
	if err := configureRules(); err == nil {
		t.Fatal("JWT secret was used as service token")
	}
	t.Setenv("ML_SERVICE_TOKEN", "test-separate-service-token-0123456789")
	if err := configureRules(); err != nil {
		t.Fatal(err)
	}
	if rulesClient == nil {
		t.Fatal("service not configured")
	}
	t.Setenv("ML_SERVICE_URL", "")
	if err := configureRules(); err != nil || rulesClient != nil {
		t.Fatal("disabled service was not cleared")
	}
}
