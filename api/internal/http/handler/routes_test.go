package handler

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/boviid/boviid/api/internal/config"
	"github.com/gin-gonic/gin"
)

// newTestRouter builds the router without a database; only paths that fail
// before touching the database may be exercised.
func newTestRouter(t *testing.T) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	cfg := config.Config{JWTSecret: []byte(strings.Repeat("s", 32)), UploadMaxBytes: 1 << 20}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	r := gin.New()
	New(nil, cfg, "2025-10-31", logger, Docs{OpenAPI: []byte(`{}`)}, nil).Register(r)
	return r
}

func TestRegisterExposesTheWholeContract(t *testing.T) {
	want := []string{
		"GET /api/openapi.json",
		"GET /api/docs/swagger.json",
		"GET /api/docs",
		"GET /api/docs/",
		"GET /api/v1/health",
		"POST /api/v1/auth/login",
		"POST /api/v1/auth/logout",
		"GET /api/v1/auth/demo-accounts",
		"GET /api/v1/auth/me",
		"GET /api/v1/public/verify/:token",
		"GET /api/v1/public/overview",
		"GET /api/v1/public/models",
		"GET /api/v1/search",
		"GET /api/v1/animals",
		"POST /api/v1/animals",
		"PATCH /api/v1/animals/:id",
		"GET /api/v1/groups",
		"POST /api/v1/groups",
		"PATCH /api/v1/groups/:id",
		"DELETE /api/v1/groups/:id",
		"GET /api/v1/animals/:id",
		"GET /api/v1/animals/:id/timeline",
		"GET /api/v1/animals/:id/lactations",
		"GET /api/v1/animals/:id/reproduction",
		"GET /api/v1/animals/:id/predictions",
		"GET /api/v1/animals/:id/calvings",
		"GET /api/v1/animals/:id/health",
		"GET /api/v1/animals/:id/movements",
		"GET /api/v1/animals/:id/offspring",
		"GET /api/v1/animals/:id/changelog",
		"GET /api/v1/animals/:id/certificate",
		"POST /api/v1/animals/:id/public-link",
		"DELETE /api/v1/animals/:id/public-link",
		"POST /api/v1/animals/:id/inseminations",
		"POST /api/v1/animals/:id/pregnancy-checks",
		"POST /api/v1/animals/:id/calvings",
		"POST /api/v1/animals/:id/treatments",
		"POST /api/v1/animals/:id/vet-procedures",
		"POST /api/v1/animals/:id/movements",
		"POST /api/v1/animals/:id/disposal",
		"DELETE /api/v1/events/:id",
		"POST /api/v1/vet-procedures/bulk",
		"GET /api/v1/herd/summary",
		"GET /api/v1/herd/gaps",
		"GET /api/v1/analytics/reproduction",
		"GET /api/v1/scan/resolve",
		"GET /api/v1/today",
		"GET /api/v1/signals",
		"GET /api/v1/dictionaries",
		"POST /api/v1/predict/insemination",
		"GET /api/v1/herd/predictions",
		"GET /api/v1/ml/models",
		"POST /api/v1/ml/recompute",
		"GET /api/v1/imports",
		"GET /api/v1/imports/:id",
		"POST /api/v1/imports",
		"GET /api/v1/import-issues/counts",
		"GET /api/v1/import-issues",
		"POST /api/v1/import-issues/:id/resolve",
		"GET /api/v1/doc-batches",
		"POST /api/v1/doc-batches",
		"GET /api/v1/doc-batches/:id",
		"PATCH /api/v1/doc-batches/:id",
		"DELETE /api/v1/doc-batches/:id",
		"POST /api/v1/doc-batches/:id/files",
		"DELETE /api/v1/doc-batches/:id/files/:fileId",
		"GET /api/v1/doc-batches/:id/files/:fileId/content",
		"POST /api/v1/doc-batches/:id/rows",
		"PATCH /api/v1/doc-batches/:id/rows/:rowId",
		"DELETE /api/v1/doc-batches/:id/rows/:rowId",
		"POST /api/v1/doc-batches/:id/apply",
		"GET /api/v1/users",
		"PATCH /api/v1/users/:id",
		"GET /api/v1/audit",
	}

	var got []string
	for _, route := range newTestRouter(t).Routes() {
		got = append(got, route.Method+" "+route.Path)
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("routes differ\n got: %v\nwant: %v", got, want)
	}
}

func TestRequestsWithoutDatabase(t *testing.T) {
	cases := []struct {
		name, method, path, body string
		status                   int
		code                     string
	}{
		{"protected route needs a session", "GET", "/api/v1/animals", "", 401, "unauthorized"},
		{"unknown api path is JSON 404", "GET", "/api/v1/nope", "", 404, "not_found"},
		{"login validates input first", "POST", "/api/v1/auth/login", `{"login":" "}`, 422, "validation"},
	}
	r := newTestRouter(t)
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body)))
			if w.Code != tc.status || !strings.Contains(w.Body.String(), `"code":"`+tc.code+`"`) {
				t.Fatalf("got %d %s, want %d %s", w.Code, w.Body.String(), tc.status, tc.code)
			}
		})
	}
}

func TestLoginIsRateLimited(t *testing.T) {
	r := newTestRouter(t)
	var last *httptest.ResponseRecorder
	for range 11 {
		last = httptest.NewRecorder()
		r.ServeHTTP(last, httptest.NewRequest("POST", "/api/v1/auth/login", strings.NewReader(`{}`)))
	}
	if last.Code != http.StatusTooManyRequests || last.Header().Get("Retry-After") != "60" {
		t.Fatalf("11th login: got %d, Retry-After %q", last.Code, last.Header().Get("Retry-After"))
	}
}
