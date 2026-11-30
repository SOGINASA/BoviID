package handler

import (
	"net/http"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// eventRoute binds a POST /animals/:id/<path> form to an event type and permission.
type eventRoute struct {
	path       string
	eventType  string
	permission string
}

var eventRoutes = []eventRoute{
	{"inseminations", model.EventInsemination, "repro:write"},
	{"pregnancy-checks", model.EventPregnancyCheck, "repro:write"},
	{"calvings", model.EventCalving, "calvings:write"},
	{"treatments", model.EventTreatment, "vet:write"},
	{"vet-procedures", model.EventVetProcedure, "vet:write"},
	{"movements", model.EventMovement, "movements:write"},
	{"disposal", model.EventDisposal, "disposal:write"},
}

// Register mounts every route on r. Keep api/cmd/api/openapi.json in sync with this list.
func (h *Handler) Register(r *gin.Engine) {
	require := middleware.Require
	limiter := middleware.NewRateLimiter()

	// OpenAPI and Swagger UI.
	r.GET("/api/openapi.json", h.openAPISpec)
	r.GET("/api/docs/swagger.json", h.openAPISpec)
	r.GET("/api/docs", func(c *gin.Context) {
		c.Redirect(http.StatusMovedPermanently, "/api/docs/")
	})
	r.GET("/api/docs/", func(c *gin.Context) {
		c.Data(http.StatusOK, "text/html; charset=utf-8", h.docs.SwaggerPage)
	})

	api := r.Group("/api/v1")

	// Public endpoints.
	api.GET("/health", h.healthCheck)
	api.POST("/auth/login", limiter.Limit("login", 10, time.Minute), h.login)
	api.POST("/auth/logout", h.logout)
	api.GET("/auth/demo-accounts", h.demoAccounts)
	api.GET("/public/verify/:token", limiter.Limit("public-verify", 30, time.Minute), h.publicVerify)
	api.GET("/public/overview", limiter.Limit("public-overview", 60, time.Minute), h.publicOverview)
	api.GET("/public/models", limiter.Limit("public-models", 60, time.Minute), h.publicModels)

	secured := api.Group("")
	secured.Use(middleware.Auth(h.db, h.cfg.JWTSecret))
	secured.GET("/auth/me", h.me)

	// Registry and passport.
	secured.GET("/search", h.search)
	secured.GET("/animals", h.listAnimals)
	secured.GET("/animals/:id", h.animalDetail)
	secured.GET("/animals/:id/timeline", h.timeline)
	secured.GET("/animals/:id/lactations", h.lactations)
	secured.GET("/animals/:id/reproduction", require("repro:read"), h.reproduction)
	secured.GET("/animals/:id/predictions", require("repro:read"), h.animalPredictions)
	secured.GET("/animals/:id/calvings", h.eventList(model.EventCalving))
	secured.GET("/animals/:id/health", require("vet:read"), h.health)
	secured.GET("/animals/:id/movements", h.eventList(model.EventMovement))
	secured.GET("/animals/:id/offspring", h.offspring)
	secured.GET("/animals/:id/changelog", h.animalChanges)
	secured.GET("/animals/:id/certificate", h.certificate)
	secured.POST("/animals/:id/public-link", h.createPublicLink)
	secured.DELETE("/animals/:id/public-link", h.revokePublicLink)
	secured.POST("/animals", require("registry:write"), h.createAnimal)
	secured.PATCH("/animals/:id", require("registry:write"), h.updateAnimal)

	// Herd groups.
	secured.GET("/groups", h.groupsList)
	secured.POST("/groups", require("groups:write"), h.createGroup)
	secured.PATCH("/groups/:id", require("groups:write"), h.updateGroup)
	secured.DELETE("/groups/:id", require("groups:write"), h.deleteGroup)

	// Model predictions (ML service, see docs/ML.md).
	secured.POST("/predict/insemination", require("repro:read"), h.predictInsemination)
	secured.GET("/herd/predictions", require("disposal:read"), h.herdPredictions)
	secured.GET("/ml/models", h.mlModels)
	secured.POST("/ml/recompute", require("imports:write"), h.recomputeNow)

	// Data entry.
	for _, route := range eventRoutes {
		secured.POST("/animals/:id/"+route.path, require(route.permission), h.createEvent(route.eventType))
	}
	secured.DELETE("/events/:id", h.deleteEvent)
	secured.POST("/vet-procedures/bulk", require("vet:write"), h.bulkProcedure)

	// Herd picture and work lists.
	secured.GET("/herd/summary", h.herdSummary)
	secured.GET("/herd/gaps", h.herdGaps)
	secured.GET("/analytics/reproduction", require("repro:read"), h.reproAnalytics)
	secured.GET("/scan/resolve", h.scanResolve)
	secured.GET("/today", h.integratedToday)
	secured.GET("/signals", h.signalProposals)
	secured.GET("/dictionaries", h.dictionaries)

	// Import center.
	secured.GET("/imports", require("imports:read"), h.importsList)
	secured.GET("/imports/:id", require("imports:read"), h.importDetail)
	secured.POST("/imports", require("imports:write"), h.uploadImport)
	secured.GET("/import-issues/counts", require("imports:read"), h.issueCounts)
	secured.GET("/import-issues", require("imports:read"), h.issuesList)
	secured.POST("/import-issues/:id/resolve", require("imports:write"), h.resolveIssue)

	// Document intake: batches of files of any kind -> draft rows -> checked events.
	secured.GET("/doc-batches", require("imports:read"), h.docBatchesList)
	secured.POST("/doc-batches", require("imports:write"), h.createDocBatch)
	secured.GET("/doc-batches/:id", require("imports:read"), h.docBatchDetail)
	secured.PATCH("/doc-batches/:id", require("imports:write"), h.renameDocBatch)
	secured.DELETE("/doc-batches/:id", require("imports:write"), h.deleteDocBatch)
	secured.POST("/doc-batches/:id/files", require("imports:write"), h.uploadDocFiles)
	secured.DELETE("/doc-batches/:id/files/:fileId", require("imports:write"), h.deleteDocFile)
	secured.GET("/doc-batches/:id/files/:fileId/content", require("imports:read"), h.docFileContent)
	secured.POST("/doc-batches/:id/rows", require("imports:write"), h.addDocRow)
	secured.PATCH("/doc-batches/:id/rows/:rowId", require("imports:write"), h.updateDocRow)
	secured.DELETE("/doc-batches/:id/rows/:rowId", require("imports:write"), h.deleteDocRow)
	secured.POST("/doc-batches/:id/apply", require("imports:write"), h.applyDocRows)

	// Administration.
	secured.GET("/users", require("users:write"), h.usersList)
	secured.PATCH("/users/:id", require("users:write"), h.updateUser)
	secured.GET("/audit", require("audit:read"), h.auditList)

	h.registerWebApp(r)
}

func (h *Handler) healthCheck(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"ok": true, "mode": "api", "as_of": h.asOf()})
}

func (h *Handler) openAPISpec(c *gin.Context) {
	c.Data(http.StatusOK, "application/json; charset=utf-8", h.docs.OpenAPI)
}

// registerWebApp serves the built frontend when WEB_DIST is set and answers
// unknown /api/ paths with a JSON 404. Other unknown paths fall back to index.html.
func (h *Handler) registerWebApp(r *gin.Engine) {
	webDir := h.cfg.WebDist
	if webDir != "" {
		r.Static("/assets", webDir+"/assets")
		r.StaticFile("/favicon.svg", webDir+"/favicon.svg")
		r.StaticFile("/", webDir+"/index.html")
	}
	r.NoRoute(func(c *gin.Context) {
		if strings.HasPrefix(c.Request.URL.Path, "/api/") {
			respond.Error(c, http.StatusNotFound, "not_found", "Нет такого адреса API")
			return
		}
		if webDir != "" {
			c.File(webDir + "/index.html")
			return
		}
		respond.Error(c, http.StatusNotFound, "not_found", "Страница не найдена")
	})
}
