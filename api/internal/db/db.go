// Package db opens the PostgreSQL connection and applies goose migrations.
package db

import (
	"fmt"
	"time"

	"github.com/pressly/goose/v3"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// Open connects to PostgreSQL and configures the connection pool.
func Open(dsn string, maxOpen, maxIdle int) (*gorm.DB, error) {
	database, err := gorm.Open(postgres.Open(dsn), &gorm.Config{TranslateError: true})
	if err != nil {
		return nil, fmt.Errorf("database connection failed: %w", err)
	}
	sqlDB, err := database.DB()
	if err != nil {
		return nil, fmt.Errorf("database initialization failed: %w", err)
	}
	sqlDB.SetMaxOpenConns(maxOpen)
	sqlDB.SetMaxIdleConns(maxIdle)
	sqlDB.SetConnMaxLifetime(30 * time.Minute)
	return database, nil
}

// Migrate applies all pending SQL migrations from dir. Only migrations change the schema.
func Migrate(database *gorm.DB, dir string) error {
	sqlDB, err := database.DB()
	if err != nil {
		return err
	}
	if err := goose.SetDialect("postgres"); err != nil {
		return err
	}
	return goose.Up(sqlDB, dir)
}

// LatestEventDate returns the date of the newest non-deleted event, or nil for an empty database.
func LatestEventDate(database *gorm.DB) *time.Time {
	var latest *time.Time
	database.Raw("SELECT max(event_date) FROM animal_events WHERE deleted_at IS NULL").Scan(&latest)
	if latest != nil && latest.IsZero() {
		return nil
	}
	return latest
}
