// Package handler implements the /api/v1 HTTP contract used by the web client.
package handler

import (
	"log/slog"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/boviid/boviid/api/internal/config"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// farmTimezone is the local time zone of the farm (North Kazakhstan).
const farmTimezone = "Asia/Qyzylorda"

// Docs are the embedded OpenAPI files served under /api/docs.
type Docs struct {
	OpenAPI     []byte
	SwaggerPage []byte
}

// Handler holds the dependencies shared by all HTTP handlers.
type Handler struct {
	db   *gorm.DB
	cfg  config.Config
	log  *slog.Logger
	docs Docs

	// rules is the Python rules service; nil means the Go lists are used for /today.
	rules *mlclient.Client

	// asOfDate (YYYY-MM-DD) is the business "today" of the data set. It moves forward
	// after a workbook import through the UI, so it is read through asOf().
	asOfMu   sync.RWMutex
	asOfDate string

	// predictions serialises model recomputes (see predictions_store.go).
	predictions predictionWorker
}

// New creates a Handler. asOfDate must already be resolved (see main); rules may be nil.
func New(
	db *gorm.DB, cfg config.Config, asOfDate string, logger *slog.Logger, docs Docs, rules *mlclient.Client,
) *Handler {
	return &Handler{
		db: db, cfg: cfg, log: logger, docs: docs, rules: rules, asOfDate: asOfDate,
		predictions: predictionWorker{queue: make(chan []string, 256)},
	}
}

// asOf returns the business date (YYYY-MM-DD).
func (h *Handler) asOf() string {
	h.asOfMu.RLock()
	defer h.asOfMu.RUnlock()
	return h.asOfDate
}

func (h *Handler) setAsOf(date string) {
	h.asOfMu.Lock()
	h.asOfDate = date
	h.asOfMu.Unlock()
}

// businessDate is the date the herd picture is computed for.
func (h *Handler) businessDate() time.Time {
	if t, err := time.Parse(time.DateOnly, h.asOf()); err == nil {
		return t
	}
	return time.Now()
}

// farmLocation is the farm's time zone, UTC when the zone database is missing.
func farmLocation() *time.Location {
	if loc, err := time.LoadLocation(farmTimezone); err == nil {
		return loc
	}
	return time.UTC
}

// localToday is the real calendar date on the farm; events may not be dated after it.
func localToday() time.Time {
	loc, err := time.LoadLocation(farmTimezone)
	if err != nil {
		loc = time.UTC
	}
	now := time.Now().In(loc)
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
}

// parsePage reads limit/offset query parameters; limit is capped at 200.
func parsePage(c *gin.Context) (limit, offset int) {
	limit, _ = strconv.Atoi(c.DefaultQuery("limit", "50"))
	offset, _ = strconv.Atoi(c.DefaultQuery("offset", "0"))
	if limit < 1 {
		limit = 50
	}
	if limit > 200 {
		limit = 200
	}
	if offset < 0 {
		offset = 0
	}
	return limit, offset
}

// requireAnimal loads the animal from the :id path parameter or responds 404.
func (h *Handler) requireAnimal(c *gin.Context) (model.Animal, bool) {
	var a model.Animal
	if h.db.First(&a, "id = ?", c.Param("id")).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Животное не найдено")
		return a, false
	}
	return a, true
}

// writeAudit appends an audit record; errors are ignored like any best-effort log.
func (h *Handler) writeAudit(entry model.Audit) {
	h.db.Create(&entry)
}
