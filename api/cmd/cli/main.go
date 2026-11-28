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

const usage = `usage:
  boviid-cli seed-users --demo
  boviid-cli load-fixtures [--replace] <db.json>`

func main() {
	args := os.Args[1:]
	switch {
	case len(args) == 2 && args[0] == "seed-users" && args[1] == "--demo":
		seedUsers(openDB())
	case len(args) >= 2 && args[0] == "load-fixtures":
		replace := len(args) == 3 && args[1] == "--replace"
		if len(args) == 3 && !replace {
			fmt.Fprintln(os.Stderr, usage)
			os.Exit(2)
		}
		path := args[len(args)-1]
		fmt.Printf("Загрузка %s\n", path)
		if err := loadFixtures(openDB(), path, replace); err != nil {
			log.Fatalf("load-fixtures: %v", err)
		}
		fmt.Println("Готово. Перезапустите API, чтобы дата «на сегодня» взялась из данных: docker compose restart api")
	default:
		fmt.Fprintln(os.Stderr, usage)
		os.Exit(2)
	}
}

func openDB() *gorm.DB {
	dsn := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if dsn == "" {
		log.Fatal("DATABASE_URL is required")
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{TranslateError: true, CreateBatchSize: 1000})
	if err != nil {
		log.Fatal("database connection failed")
	}
	return db
}

func seedUsers(db *gorm.DB) {
	password := os.Getenv("DEMO_PASSWORD")
	if len(password) < 12 {
		log.Fatal("DEMO_PASSWORD must be at least 12 characters")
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
