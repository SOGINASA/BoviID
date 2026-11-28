package model

import (
	"time"

	"gorm.io/datatypes"
)

// User is a person who signs in to the web application.
type User struct {
	ID           string    `gorm:"primaryKey;type:uuid" json:"id"`
	Login        string    `gorm:"uniqueIndex;not null" json:"login"`
	FullName     string    `gorm:"not null" json:"full_name"`
	PasswordHash string    `gorm:"not null" json:"-"`
	Role         string    `gorm:"not null" json:"role"`
	Active       bool      `gorm:"not null;default:true" json:"active"`
	CreatedAt    time.Time `json:"created_at"`
}

func (User) TableName() string { return "users" }

// Audit is a row of the append-only change log.
type Audit struct {
	ID       string    `gorm:"primaryKey;type:uuid"`
	UserID   *string   `gorm:"type:uuid"`
	At       time.Time `gorm:"index"`
	Entity   string
	EntityID string
	AnimalID *string `gorm:"type:uuid;index"`
	Action   string
	Summary  string
	Before   datatypes.JSON
	After    datatypes.JSON
}

func (Audit) TableName() string { return "audit_log" }

// PublicLink is a revocable verification link for a printed passport.
// The token itself is stored only as a SHA-256 hash and an AES-GCM ciphertext.
type PublicLink struct {
	ID              string `gorm:"primaryKey;type:uuid"`
	AnimalID        string `gorm:"type:uuid;index"`
	TokenHash       string `gorm:"uniqueIndex"`
	TokenCiphertext []byte
	CreatedBy       string `gorm:"type:uuid"`
	CreatedAt       time.Time
	RevokedAt       *time.Time
}

func (PublicLink) TableName() string { return "public_links" }
