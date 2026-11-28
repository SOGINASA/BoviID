package handler

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/boviid/boviid/api/internal/config"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/pressly/goose/v3"
	"gorm.io/datatypes"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// openTestSchema migrates an isolated random schema and drops it after the test.
// It never writes to the application tables.
func openTestSchema(t *testing.T, dsn string) *gorm.DB {
	t.Helper()
	base, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	baseSQL, _ := base.DB()
	t.Cleanup(func() { baseSQL.Close() })

	schema := "rules_test_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	if err := base.Exec("CREATE SCHEMA " + schema).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { base.Exec("DROP SCHEMA " + schema + " CASCADE") })
	for _, extension := range []string{"pgcrypto", "pg_trgm", "btree_gist"} {
		if err := base.Exec("CREATE EXTENSION IF NOT EXISTS " + extension + " WITH SCHEMA public").Error; err != nil {
			t.Fatal(err)
		}
	}

	parsed, err := url.Parse(dsn)
	if err != nil || parsed.Scheme == "" {
		t.Fatal("test DSN must be a postgres URL")
	}
	query := parsed.Query()
	query.Set("search_path", schema+",public")
	parsed.RawQuery = query.Encode()
	testDB, err := gorm.Open(postgres.Open(parsed.String()), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, _ := testDB.DB()
	t.Cleanup(func() { sqlDB.Close() })

	_, source, _, _ := runtime.Caller(0)
	migrations := filepath.Join(filepath.Dir(source), "..", "..", "..", "migrations")
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatal(err)
	}
	if err := goose.Up(sqlDB, migrations); err != nil {
		t.Fatal(err)
	}
	return testDB
}

func createTestEvent(t *testing.T, db *gorm.DB, animalID, userID, kind, day, payload string, deleted bool) {
	t.Helper()
	date, _ := time.Parse(time.DateOnly, day)
	e := model.Event{
		ID:              uuid.NewString(),
		AnimalID:        animalID,
		Type:            kind,
		EventDate:       date,
		CreatedAt:       time.Now(),
		CreatedBy:       userID,
		Source:          "manual",
		Raw:             datatypes.JSON(payload),
		Payload:         datatypes.JSON(payload),
		MatchConfidence: "manual",
	}
	if deleted {
		e.DeletedAt = gorm.DeletedAt{Time: time.Now(), Valid: true}
	}
	if err := db.Create(&e).Error; err != nil {
		t.Fatal(err)
	}
}

func TestPostgresRulesEndToEnd(t *testing.T) {
	dsn := os.Getenv("BOVIID_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set BOVIID_TEST_DATABASE_URL to run PostgreSQL integration")
	}
	testDB := openTestSchema(t, dsn)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	h := New(testDB, config.Config{}, "2026-10-31", logger, Docs{}, pythonClient(t))

	u := model.User{ID: uuid.NewString(), Login: "test-vet", FullName: "Test", Role: "vet",
		PasswordHash: "test-only", Active: true}
	if err := testDB.Create(&u).Error; err != nil {
		t.Fatal(err)
	}
	animal := model.Animal{ID: uuid.NewString(), Sex: "female", Origin: "own", Status: "in_herd", CreatedFrom: "manual"}
	if err := testDB.Create(&animal).Error; err != nil {
		t.Fatal(err)
	}
	if err := testDB.Create(&model.AnimalState{AnimalID: animal.ID, Phys: "inseminated"}).Error; err != nil {
		t.Fatal(err)
	}
	futureBirth, _ := time.Parse(time.DateOnly, "2026-11-15")
	futureAnimal := model.Animal{ID: uuid.NewString(), Sex: "female", BirthDate: &futureBirth, Origin: "own",
		Status: "in_herd", CreatedFrom: "manual"}
	if err := testDB.Create(&futureAnimal).Error; err != nil {
		t.Fatal(err)
	}
	createTestEvent(t, testDB, animal.ID, u.ID, "milk_test", "2026-09-20", `{"scc_k":250,"dim":30}`, false)
	createTestEvent(t, testDB, animal.ID, u.ID, "milk_test", "2026-10-20", `{"scc_k":350,"dim":60}`, false)
	createTestEvent(t, testDB, animal.ID, u.ID, "insemination", "2026-09-20", `{}`, false)
	createTestEvent(t, testDB, animal.ID, u.ID, "milk_test", "2026-11-01", `{"scc_k":0,"dim":70}`, false)
	createTestEvent(t, testDB, animal.ID, u.ID, "milk_test", "2026-10-25", `{"scc_k":0,"dim":65}`, true)

	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(func(c *gin.Context) { middleware.SetUser(c, u) })
	router.GET("/today", h.integratedToday)
	router.GET("/signals", h.signalProposals)

	res := httptest.NewRecorder()
	router.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/today", nil))
	if res.Code != http.StatusOK {
		t.Fatal(res.Code, res.Body.String())
	}
	var todayResult struct {
		Lists []struct {
			Key   string
			Total int
		}
		RulesSource string `json:"rules_source"`
	}
	if err := json.Unmarshal(res.Body.Bytes(), &todayResult); err != nil {
		t.Fatal(err)
	}
	counts := map[string]int{}
	for _, list := range todayResult.Lists {
		counts[list.Key] = list.Total
	}
	if todayResult.RulesSource != "python" || counts["high_scc"] != 1 || counts["preg_check"] != 1 {
		t.Fatalf("unexpected today response %s", res.Body.String())
	}

	// A canonical check is written as an event, then included on the very next read.
	createTestEvent(t, testDB, animal.ID, u.ID, "pregnancy_check", "2026-10-25", `{"result":"open"}`, false)
	res = httptest.NewRecorder()
	router.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/signals", nil))
	if res.Code != http.StatusOK {
		t.Fatal(res.Code, res.Body.String())
	}
	var decoded mlclient.Result
	if err := json.Unmarshal(res.Body.Bytes(), &decoded); err != nil {
		t.Fatal(err)
	}
	if len(decoded.Signals) != 4 {
		t.Fatal("future animal entered snapshot", len(decoded.Signals))
	}
	for _, s := range decoded.Signals {
		if s.Rule == "pregnancy_check" && s.State != "no_signal" {
			t.Fatal("new check was not applied")
		}
	}

	// Broken transport must be visible as 503, without a legacy/empty success response.
	h.rules, _ = mlclient.New("http://127.0.0.1:1", "test-only-unavailable-token-0123456789")
	res = httptest.NewRecorder()
	router.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/today", nil))
	if res.Code != http.StatusServiceUnavailable {
		t.Fatal("failed service concealed", res.Code)
	}
}
