package handler

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/boviid/boviid/api/internal/model"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// TestListItemsMatchesListItem checks the batched registry rows against the per-animal
// listItem on a loaded database (read only):
//
//	BOVIID_COMPARE_DATABASE_URL=postgres://… AS_OF=2026-10-31 go test -run ListItems ./internal/http/handler
func TestListItemsMatchesListItem(t *testing.T) {
	dsn := os.Getenv("BOVIID_COMPARE_DATABASE_URL")
	if dsn == "" {
		t.Skip("BOVIID_COMPARE_DATABASE_URL is not set")
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	asOf := os.Getenv("AS_OF")
	if asOf == "" {
		asOf = "2026-10-31"
	}
	h := &Handler{db: db, asOfDate: asOf}
	var animals []model.Animal
	db.Order("id").Find(&animals)
	if len(animals) == 0 {
		t.Skip("no animals in the database")
	}
	batch := h.listItems(animals)
	for i, a := range animals {
		want, _ := json.Marshal(h.listItem(a))
		got, _ := json.Marshal(batch[i])
		if string(want) != string(got) {
			t.Fatalf("animal %s:\n want %s\n  got %s", a.ID, want, got)
		}
	}
	t.Logf("%d animals match", len(animals))
}
