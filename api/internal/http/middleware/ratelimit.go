package middleware

import (
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/gin-gonic/gin"
)

// maxRateKeys bounds memory: past it, expired windows are dropped, and if the table
// is still full new clients are rejected instead of growing the map.
const maxRateKeys = 4096

type rateWindow struct {
	started time.Time
	count   int
}

// RateLimiter is a fixed-window, per-client-IP limiter shared by several scopes.
// It is per process: with several replicas move the limit to a gateway or shared store.
type RateLimiter struct {
	mu      sync.Mutex
	windows map[string]rateWindow
}

// NewRateLimiter creates an empty limiter.
func NewRateLimiter() *RateLimiter {
	return &RateLimiter{windows: map[string]rateWindow{}}
}

// Limit allows max requests per period per client IP within scope.
func (l *RateLimiter) Limit(scope string, max int, period time.Duration) gin.HandlerFunc {
	return func(c *gin.Context) {
		if l.blocked(scope+"/"+c.ClientIP(), max, period) {
			c.Header("Retry-After", strconv.Itoa(int(period.Seconds())))
			respond.Error(c, http.StatusTooManyRequests, "rate_limited",
				"Слишком много запросов. Попробуйте позже")
			return
		}
		c.Next()
	}
}

func (l *RateLimiter) blocked(key string, max int, period time.Duration) bool {
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()

	w, ok := l.windows[key]
	if !ok || now.Sub(w.started) >= period {
		w = rateWindow{started: now}
	}
	w.count++
	l.windows[key] = w
	blocked := w.count > max

	if len(l.windows) > maxRateKeys {
		for k, v := range l.windows {
			if now.Sub(v.started) >= period {
				delete(l.windows, k)
			}
		}
		if len(l.windows) > maxRateKeys {
			delete(l.windows, key)
			blocked = true
		}
	}
	return blocked
}
