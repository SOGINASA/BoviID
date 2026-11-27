package main

import (
	"fmt"
	"log"
	"os"
	"strings"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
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
		hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
		if err != nil { log.Fatal("password hashing failed") }
		u := user{ID: uuid.NewString(), Login: account.login, FullName: account.name, PasswordHash: string(hash), Role: account.role, Active: true}
		if err := db.Where("login = ?", u.Login).Assign(user{FullName: u.FullName, PasswordHash: u.PasswordHash, Role: u.Role, Active: true}).FirstOrCreate(&u).Error; err != nil {
			log.Fatalf("could not seed account %s: %v", account.login, err)
		}
	}
	fmt.Println("Demo users are ready. Set DEMO_PASSWORD to the password configured for these accounts.")
}
