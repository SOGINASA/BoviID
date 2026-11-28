// Package config reads the API settings from environment variables once at startup.
package config

import (
	"errors"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config holds every environment-driven setting of the API process.
type Config struct {
	DatabaseURL   string
	JWTSecret     []byte
	Port          string
	RunMigrations bool
	DBMaxOpen     int
	DBMaxIdle     int

	// AsOfDate is the business date (YYYY-MM-DD). Empty means "derive from data".
	AsOfDate string

	// WebDist, when set, makes the API also serve the built frontend.
	WebDist      string
	CookieSecure bool

	DemoMode     bool
	DemoPassword string

	UploadMaxBytes int64

	// MLServiceURL enables the Python rules service for /today and /signals.
	// MLServiceToken is a separate shared secret; JWT_SECRET is never reused for it.
	MLServiceURL   string
	MLServiceToken string

	// CORSAllowedOrigins are browser origins allowed to call the API cross-origin
	// with credentials (comma-separated CORS_ALLOWED_ORIGINS). Empty disables CORS.
	CORSAllowedOrigins []string
}

// Load reads and validates the environment.
func Load() (Config, error) {
	cfg := Config{
		DatabaseURL:    os.Getenv("DATABASE_URL"),
		JWTSecret:      []byte(os.Getenv("JWT_SECRET")),
		Port:           envString("PORT", "8080"),
		RunMigrations:  os.Getenv("RUN_MIGRATIONS") == "1",
		DBMaxOpen:      envInt("DB_MAX_OPEN", 20),
		DBMaxIdle:      envInt("DB_MAX_IDLE", 5),
		AsOfDate:       strings.TrimSpace(os.Getenv("AS_OF_DATE")),
		WebDist:        os.Getenv("WEB_DIST"),
		CookieSecure:   strings.EqualFold(os.Getenv("COOKIE_SECURE"), "true"),
		DemoMode:       strings.EqualFold(os.Getenv("DEMO_MODE"), "true"),
		DemoPassword:   os.Getenv("DEMO_PASSWORD"),
		UploadMaxBytes: int64(envInt("UPLOAD_MAX_BYTES", 20<<20)),
		MLServiceURL:   strings.TrimSpace(os.Getenv("ML_SERVICE_URL")),
		MLServiceToken: os.Getenv("ML_SERVICE_TOKEN"),

		CORSAllowedOrigins: envList("CORS_ALLOWED_ORIGINS"),
	}

	if cfg.DatabaseURL == "" {
		return cfg, errors.New("DATABASE_URL is required")
	}
	if len(cfg.JWTSecret) < 32 {
		return cfg, errors.New("JWT_SECRET must contain at least 32 characters")
	}
	if cfg.AsOfDate != "" {
		if _, err := time.Parse(time.DateOnly, cfg.AsOfDate); err != nil {
			return cfg, errors.New("AS_OF_DATE must use YYYY-MM-DD")
		}
	}
	return cfg, nil
}

// DemoAccountsEnabled reports whether demo logins may be shown on the sign-in page.
func (c Config) DemoAccountsEnabled() bool {
	return c.DemoMode && len(c.DemoPassword) >= 12
}

func envString(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envList(key string) []string {
	var out []string
	for _, v := range strings.Split(os.Getenv(key), ",") {
		if v = strings.TrimRight(strings.TrimSpace(v), "/"); v != "" {
			out = append(out, v)
		}
	}
	return out
}

func envInt(key string, fallback int) int {
	v, err := strconv.Atoi(os.Getenv(key))
	if err != nil || v < 1 {
		return fallback
	}
	return v
}
