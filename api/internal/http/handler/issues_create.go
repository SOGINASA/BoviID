package handler

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/model"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// "Создать новое животное" in the review queue: the record names an inventory number
// that matches nobody, and the reviewer confirms it is a separate animal. The card gets
// only what the record states (number, sex where the sheet implies it, the date it was seen);
// everything else stays empty and shows as a gap in the passport.

// Sheets whose rows always describe a cow.
var cowSheets = map[string]bool{
	"Контрольные дойки": true, "Осеменения": true, "Отёлы": true, "Ветжурнал": true,
}

// Codes the review screen resolves by choosing an animal; only there may a new one be created.
var createCodes = map[string]bool{"animal_not_found": true, "name_only": true, "name_only_inferred": true}

var invKeys = []string{"Инв. №", "Инв. № коровы", "Animal ID"}
var dateKeys = []string{"Дата", "Дата отёла", "Test date", "Осеменение"}

type newAnimalPlan struct {
	inv     string
	sex     string
	phys    string
	from    time.Time
	validTo *time.Time
	sheet   string
	row     int
}

func rawInventory(raw map[string]any) string {
	for _, k := range invKeys {
		switch v := raw[k].(type) {
		case float64:
			if v > 0 && v == float64(int(v)) {
				return strconv.Itoa(int(v))
			}
		case string:
			if n, err := strconv.Atoi(strings.TrimSpace(v)); err == nil && n > 0 {
				return strconv.Itoa(n)
			}
		}
	}
	return ""
}

func rawDate(raw map[string]any) *time.Time {
	for _, k := range dateKeys {
		s, ok := raw[k].(string)
		if !ok {
			continue
		}
		s = strings.TrimSpace(s)
		for _, layout := range []string{"02.01.2006", time.DateOnly} {
			if t, err := time.Parse(layout, s); err == nil {
				return &t
			}
		}
	}
	return nil
}

func rawSex(sheet string, raw map[string]any, hint string) string {
	if cowSheets[sheet] {
		return "female"
	}
	if hint == "female" || hint == "male" {
		return hint
	}
	switch strings.ToLower(strings.TrimSpace(fmt.Sprint(raw["Пол"]))) {
	case "тёлка", "телка", "корова", "тёлочка", "телочка", "ж":
		return "female"
	case "бычок", "бык", "м":
		return "male"
	}
	return ""
}

// planNewAnimal checks that a card can be created from the issue; the second value
// is a reason in plain words when it cannot.
func (h *Handler) planNewAnimal(issue model.ImportIssue, sexHint string) (newAnimalPlan, string) {
	if !createCodes[issue.Code] {
		return newAnimalPlan{}, "Для этой записи создание животного не предусмотрено"
	}
	raw := map[string]any{}
	_ = json.Unmarshal(issue.Raw, &raw)
	p := newAnimalPlan{sheet: issue.Sheet, row: issue.Row}

	p.inv = rawInventory(raw)
	if p.inv == "" {
		return p, "В записи нет инв. № — создать карточку не из чего. Выберите животное из стада или пропустите запись"
	}
	p.sex = rawSex(issue.Sheet, raw, sexHint)
	if p.sex == "" {
		return p, "Укажите пол животного: по записи его не определить"
	}
	p.phys = "young"
	if cowSheets[issue.Sheet] {
		p.phys = "open"
	}
	p.from = h.businessDate()
	if d := rawDate(raw); d != nil {
		p.from = *d
	}

	// The number must be free on the record date; a later owner of the same number
	// closes this card's period the day before.
	var busy int64
	h.db.Model(&model.Identifier{}).
		Where("kind = ? AND value = ? AND valid_from <= ? AND (valid_to IS NULL OR valid_to >= ?)",
			identInventory, p.inv, p.from, p.from).
		Count(&busy)
	if busy > 0 {
		return p, fmt.Sprintf("Инв. № %s на %s уже записан за другим животным — выберите его в списке кандидатов",
			p.inv, p.from.Format("02.01.2006"))
	}
	var next model.Identifier
	err := h.db.Where("kind = ? AND value = ? AND valid_from > ?", identInventory, p.inv, p.from).
		Order("valid_from").First(&next).Error
	if err == nil && next.ValidFrom != nil {
		to := next.ValidFrom.AddDate(0, 0, -1)
		p.validTo = &to
	}
	return p, ""
}

// createAnimalFromIssue writes the card, its inventory number and an empty state.
func createAnimalFromIssue(tx *gorm.DB, p newAnimalPlan) (string, error) {
	id := uuid.NewString()
	a := model.Animal{
		ID:          id,
		Sex:         p.sex,
		Origin:      "own",
		Status:      "in_herd",
		CreatedFrom: "manual",
	}
	if err := tx.Create(&a).Error; err != nil {
		return "", err
	}
	note := fmt.Sprintf("Создано при разборе импорта: %s, строка %d", p.sheet, p.row)
	from := p.from
	ident := model.Identifier{
		ID: uuid.NewString(), AnimalID: id, Kind: identInventory, Value: p.inv,
		ValidFrom: &from, ValidTo: p.validTo, Note: &note,
	}
	if err := tx.Create(&ident).Error; err != nil {
		return "", err
	}
	if err := tx.Create(&model.AnimalState{AnimalID: id, Phys: p.phys}).Error; err != nil {
		return "", err
	}
	return id, nil
}
