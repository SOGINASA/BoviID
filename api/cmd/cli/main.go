package main

import (
	"fmt"
	"log"
	"os"
	"strings"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

type user struct {
	ID           string `gorm:"primaryKey;type:uuid"`
	Login        string `gorm:"uniqueIndex"`
	FullName     string
	PasswordHash string
	Role         string
	Active       bool
}

func (user) TableName() string { return "users" }

func main() {
	if len(os.Args) != 3 || os.Args[1] != "seed-users" || os.Args[2] != "--demo" {
		fmt.Fprintln(os.Stderr, "usage: boviid-cli seed-users --demo")
		os.Exit(2)
	}
	dsn := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	password := os.Getenv("DEMO_PASSWORD")
	if dsn == "" || len(password) < 12 {
		log.Fatal("DATABASE_URL is required and DEMO_PASSWORD must be at least 12 characters")
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{TranslateError: true})
	if err != nil {
		log.Fatal("database connection failed")
	}
	accounts := []struct{ login, name, role string }{
		{"zootech", "Зоотехник", "zootech"},
		{"vet", "Ветврач", "vet"},
		{"operator", "Оператор", "operator"},
		{"manager", "Руководитель", "manager"},
	}
	for _, account := range accounts {
		hash, err := auth.HashPassword(password)
		if err != nil {
			log.Fatal("password hashing failed")
		}
		u := user{
			ID:           uuid.NewString(),
			Login:        account.login,
			FullName:     account.name,
			PasswordHash: hash,
			Role:         account.role,
			Active:       true,
		}
		// Existing accounts get the new password, name and role; missing ones are created.
		update := user{FullName: u.FullName, PasswordHash: u.PasswordHash, Role: u.Role, Active: true}
		if err := db.Where("login = ?", u.Login).Assign(update).FirstOrCreate(&u).Error; err != nil {
			log.Fatalf("could not seed account %s: %v", account.login, err)
		}
	}
	fmt.Println("Demo users are ready. Set DEMO_PASSWORD to the password configured for these accounts.")
}
