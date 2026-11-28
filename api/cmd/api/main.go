// Command api runs the BoviID HTTP API.
package main

import (
	_ "embed"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/boviid/boviid/api/internal/config"
	"github.com/boviid/boviid/api/internal/db"
	"github.com/boviid/boviid/api/internal/http/handler"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// openapi.json is the source of truth for the HTTP contract; keep it in sync with handler.Register.
//
//go:embed openapi.json
var openAPISpec []byte

//go:embed swagger.html
var swaggerPage []byte

const farmTimezone = "Asia/Qyzylorda"

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(logger); err != nil {
		logger.Error("api stopped", "error", err)
		os.Exit(1)
	}
}

func run(logger *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	database, err := db.Open(cfg.DatabaseURL, cfg.DBMaxOpen, cfg.DBMaxIdle)
	if err != nil {
		return err
	}
	if cfg.RunMigrations {
		if err := db.Migrate(database, "migrations"); err != nil {
			return errors.Join(errors.New("migration failed"), err)
		}
	}

	asOfDate := resolveAsOfDate(cfg.AsOfDate, database)
	docs := handler.Docs{OpenAPI: openAPISpec, SwaggerPage: swaggerPage}
	rules, err := handler.NewRulesClient(cfg)
	if err != nil {
		return errors.Join(errors.New("rules configuration invalid"), err)
	}

	r := gin.New()
	r.Use(middleware.RequestID(), gin.Recovery(), middleware.AccessLog(logger), middleware.CORS(cfg.CORSAllowedOrigins))
	h := handler.New(database, cfg, asOfDate, logger, docs, rules)
	h.Register(r)
	h.StartPredictionWorker()

	server := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           r,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       90 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
	logger.Info("BoviID API listening", "addr", server.Addr, "as_of", asOfDate)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

// resolveAsOfDate picks the business date: AS_OF_DATE if set, otherwise the date of the
// newest event (the data set is historical), otherwise today on the farm.
func resolveAsOfDate(configured string, database *gorm.DB) string {
	if configured != "" {
		return configured
	}
	if latest := db.LatestEventDate(database); latest != nil {
		return latest.Format(time.DateOnly)
	}
	loc, err := time.LoadLocation(farmTimezone)
	if err != nil {
		loc = time.UTC
	}
	return time.Now().In(loc).Format(time.DateOnly)
}
