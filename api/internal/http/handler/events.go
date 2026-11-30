package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// undoWindow is how long the author may cancel a manual record.
const undoWindow = 15 * time.Minute

// newCalfGroup receives calves born alive.
const newCalfGroup = "Телята до 3 мес"

// eventPermissions is the permission needed to create or cancel each event type.
var eventPermissions = map[string]string{
	model.EventInsemination:   "repro:write",
	model.EventPregnancyCheck: "repro:write",
	model.EventCalving:        "calvings:write",
	model.EventTreatment:      "vet:write",
	model.EventVetProcedure:   "vet:write",
	model.EventMovement:       "movements:write",
	model.EventDisposal:       "disposal:write",
}

// disposalStatus maps the disposal kind to the resulting animal status.
var disposalStatus = map[string]string{
	"sale":          "sold",
	"breeding_sale": "sold",
	"cull_sale":     "culled",
	"forced_cull":   "culled",
	"death":         "died",
	"other":         "disposed",
}

var errCalfHasHistory = errors.New("calf created at calving already has history")

// manualEvent is a record being entered from a form.
type manualEvent struct {
	event   model.Event
	animal  model.Animal
	user    model.User
	date    time.Time
	payload map[string]any
	calfID  string
	// id is the client-generated event id (see clientID); empty means a new random id.
	id string
}

// treatmentPeriod returns the end of the course and the first day milk may be sold:
// milk_ok_from = date + course_days + milk_withdrawal_days. It is always computed
// on the server; a client value for milk_ok_from is ignored.
func treatmentPeriod(date time.Time, p map[string]any) (courseEnd, milkOK time.Time) {
	course := intValue(p["course_days"])
	withdrawal := intValue(p["milk_withdrawal_days"])
	return date.AddDate(0, 0, course), date.AddDate(0, 0, course+withdrawal)
}

// createEvent handles POST /animals/:id/<event>.
func (h *Handler) createEvent(eventType string) gin.HandlerFunc {
	return func(c *gin.Context) {
		u, ok := middleware.CurrentUser(c)
		if !ok {
			return
		}
		a, ok := h.requireAnimal(c)
		if !ok {
			return
		}
		var payload map[string]any
		if c.ShouldBindJSON(&payload) != nil {
			respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный JSON")
			return
		}
		cid, hasCID := clientID(payload["client_id"])
		delete(payload, "client_id")
		if hasCID && h.replayEvent(c, cid, eventType, a, payload) {
			return
		}
		date, ok := eventDateFromPayload(c, payload)
		if !ok {
			return
		}
		if a.Status != "in_herd" {
			respond.Error(c, http.StatusConflict, "invalid_state", "Нельзя добавить событие выбывшему животному")
			return
		}
		if !h.validateEvent(c, eventType, date, payload) {
			return
		}

		ev := &manualEvent{animal: a, user: u, date: date, payload: payload, id: cid}
		if err := h.db.Transaction(func(tx *gorm.DB) error { return h.saveEvent(tx, eventType, ev) }); err != nil {
			h.log.Error("event transaction failed", "request_id", c.GetString("request_id"), "error", err)
			respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось сохранить запись")
			return
		}

		response := gin.H{
			"id":        ev.event.ID,
			"animal_id": a.ID,
			"message":   eventTitle(eventType, payload) + " записано",
		}
		if eventType == model.EventTreatment {
			response["milk_ok_from"] = payload["milk_ok_from"]
		}
		if ev.calfID != "" {
			response["calf_id"] = ev.calfID
		}
		h.refreshPredictionsAsync(a.ID)
		c.JSON(http.StatusCreated, response)
	}
}

// clientID reads the "client_id" an offline client (the iOS app) generates when the record
// is made. The event — or the animal, for POST /animals — is stored under that id, so a
// retry after a lost response finds the first write instead of creating a duplicate.
func clientID(v any) (string, bool) {
	s, _ := v.(string)
	id, err := uuid.Parse(strings.TrimSpace(s))
	if err != nil {
		return "", false
	}
	return id.String(), true
}

// replayEvent answers a repeated POST with the record already saved under client id cid.
// It reports false when no record has that id yet.
func (h *Handler) replayEvent(c *gin.Context, cid, eventType string, a model.Animal, payload map[string]any) bool {
	var prev model.Event
	if h.db.Unscoped().Where("id = ?", cid).First(&prev).Error != nil {
		return false
	}
	switch {
	case prev.AnimalID != a.ID || prev.Type != eventType:
		respond.Error(c, http.StatusConflict, "client_id_taken", "Этот идентификатор записи уже занят другой записью")
	case prev.DeletedAt.Valid:
		respond.Error(c, http.StatusConflict, "event_cancelled", "Эта запись уже была отменена")
	default:
		c.JSON(http.StatusOK, gin.H{
			"id":        prev.ID,
			"animal_id": a.ID,
			"message":   eventTitle(eventType, payload) + " уже записано",
			"replayed":  true,
		})
	}
	return true
}

// eventDateFromPayload validates the required "date" field: YYYY-MM-DD, not in the future.
func eventDateFromPayload(c *gin.Context, payload map[string]any) (time.Time, bool) {
	raw, ok := payload["date"].(string)
	if !ok {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Укажите дату",
			respond.Field("date", "Поле обязательно"))
		return time.Time{}, false
	}
	date, err := time.Parse(time.DateOnly, raw)
	if err != nil {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте дату",
			respond.Field("date", "Ожидается формат ГГГГ-ММ-ДД"))
		return time.Time{}, false
	}
	if date.After(localToday()) {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Дата не может быть в будущем",
			respond.Field("date", "Проверьте дату"))
		return time.Time{}, false
	}
	return date, true
}

// validateEvent checks type-specific fields. For treatments it also fills in
// treatment_until and milk_ok_from.
func (h *Handler) validateEvent(c *gin.Context, eventType string, date time.Time, p map[string]any) bool {
	if message, details := h.eventProblem(eventType, date, p); message != "" {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", message, details...)
		return false
	}
	return true
}

// eventProblem returns the reason a record cannot be saved, or "" when it can. It is shared
// by the entry forms and the document intake, so both obey the same rules.
func (h *Handler) eventProblem(eventType string, date time.Time, p map[string]any) (string, []map[string]string) {
	invalid := func(message string, details ...map[string]string) (string, []map[string]string) {
		return message, details
	}

	switch eventType {
	case model.EventInsemination:
		if stringValue(p["bull_id"]) == "" || stringValue(p["technician"]) == "" {
			return invalid("Укажите быка и техника")
		}
		if hd := stringValue(p["heat_detection"]); hd != "observation" && hd != "synchronization" {
			return invalid("Проверьте способ выявления охоты")
		}
		var n int64
		h.db.Table("bulls").Where("id = ?", p["bull_id"]).Count(&n)
		if n == 0 {
			return invalid("Бык не найден", respond.Field("bull_id", "Выберите быка из справочника"))
		}

	case model.EventPregnancyCheck:
		if r := stringValue(p["result"]); r != "pregnant" && r != "open" {
			return invalid("Выберите результат УЗИ")
		}

	case model.EventCalving:
		if e := stringValue(p["ease"]); e != "easy" && e != "assisted" && e != "difficult" {
			return invalid("Проверьте ход отёла")
		}
		alive, ok := p["calf_alive"].(bool)
		if !ok {
			return invalid("Укажите исход телёнка")
		}
		if sex := stringValue(p["calf_sex"]); alive && sex != "female" && sex != "male" {
			return invalid("Укажите пол телёнка")
		}

	case model.EventTreatment:
		if stringValue(p["diagnosis"]) == "" || stringValue(p["drug"]) == "" {
			return invalid("Укажите диагноз и препарат")
		}
		course, withdrawal := intValue(p["course_days"]), intValue(p["milk_withdrawal_days"])
		if course < 0 || withdrawal < 0 || course > 60 || withdrawal > 60 {
			return invalid("Проверьте сроки лечения", respond.Field("course_days", "Допустимо от 0 до 60 дней"))
		}
		courseEnd, milkOK := treatmentPeriod(date, p)
		p["treatment_until"] = formatDate(courseEnd)
		p["milk_ok_from"] = formatDate(milkOK)

	case model.EventVetProcedure:
		kind := stringValue(p["kind"])
		if stringValue(p["procedure"]) == "" || (kind != "test" && kind != "vaccination") {
			return invalid("Укажите вид и тип ветмероприятия")
		}

	case model.EventMovement:
		if stringValue(p["to_group"]) == "" {
			return invalid("Выберите группу назначения")
		}

	case model.EventDisposal:
		if _, ok := disposalStatus[stringValue(p["kind"])]; !ok {
			return invalid("Выберите вид выбытия")
		}
	}
	return "", nil
}

// saveEvent inserts the event, updates the derived animal state and writes the audit record.
func (h *Handler) saveEvent(tx *gorm.DB, eventType string, ev *manualEvent) error {
	raw, _ := json.Marshal(ev.payload)
	id := ev.id
	if id == "" {
		id = uuid.NewString()
	}
	ev.event = model.Event{
		ID:              id,
		AnimalID:        ev.animal.ID,
		Type:            eventType,
		EventDate:       ev.date,
		CreatedAt:       time.Now(),
		CreatedBy:       ev.user.ID,
		Source:          "manual",
		Raw:             datatypes.JSON(raw),
		Payload:         datatypes.JSON(raw),
		MatchConfidence: "manual",
	}
	if err := tx.Create(&ev.event).Error; err != nil {
		return err
	}

	var err error
	switch eventType {
	case model.EventPregnancyCheck:
		err = h.applyPregnancyCheck(tx, ev)
	case model.EventInsemination:
		err = applyInsemination(tx, ev)
	case model.EventCalving:
		err = applyCalving(tx, ev)
	case model.EventTreatment:
		err = applyTreatment(tx, ev, h.businessDate())
	case model.EventMovement:
		err = h.applyMovement(tx, ev)
	case model.EventDisposal:
		err = applyDisposal(tx, ev)
	}
	if err != nil {
		return err
	}

	// Calving and movement add server-side fields to the payload.
	if eventType == model.EventCalving || eventType == model.EventMovement {
		raw, _ = json.Marshal(ev.payload)
		err := tx.Model(&ev.event).Updates(map[string]any{
			"payload": datatypes.JSON(raw),
			"raw":     datatypes.JSON(raw),
		}).Error
		if err != nil {
			return err
		}
	}

	return tx.Create(&model.Audit{
		ID:       uuid.NewString(),
		UserID:   &ev.user.ID,
		At:       ev.event.CreatedAt,
		Entity:   "event",
		EntityID: ev.event.ID,
		AnimalID: &ev.animal.ID,
		Action:   "create",
		Summary:  eventTitle(eventType, ev.payload) + ": " + eventSummary(eventType, ev.payload),
		After:    datatypes.JSON(raw),
	}).Error
}

// loadState reads the animal state inside tx, starting from an empty row if there is none.
func loadState(tx *gorm.DB, animalID string) (model.AnimalState, error) {
	state := model.AnimalState{AnimalID: animalID}
	err := tx.Where("animal_id = ?", animalID).First(&state).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return state, err
	}
	state.AnimalID = animalID
	return state, nil
}

// setPayload stores a modified payload on an existing event.
func setPayload(tx *gorm.DB, e *model.Event, p map[string]any) error {
	data, _ := json.Marshal(p)
	return tx.Model(e).Update("payload", datatypes.JSON(data)).Error
}

// applyPregnancyCheck copies the result onto the insemination it checks and sets the state.
func (h *Handler) applyPregnancyCheck(tx *gorm.DB, ev *manualEvent) error {
	var insemination model.Event
	err := tx.Where("animal_id = ? AND type = 'insemination' AND event_date <= ? AND deleted_at IS NULL",
		ev.animal.ID, ev.date).
		Order("event_date DESC, created_at DESC").
		First(&insemination).Error
	if err == nil {
		p := eventPayload(insemination)
		p["check_date"] = formatDate(ev.date)
		p["check_result"] = ev.payload["result"]
		if err := setPayload(tx, &insemination, p); err != nil {
			return err
		}
	}

	state := model.AnimalState{AnimalID: ev.animal.ID}
	tx.Where("animal_id = ?", ev.animal.ID).First(&state)
	if ev.payload["result"] == "pregnant" {
		state.Phys = "pregnant"
	} else {
		state.Phys = "open"
	}
	return tx.Save(&state).Error
}

func applyInsemination(tx *gorm.DB, ev *manualEvent) error {
	state := model.AnimalState{AnimalID: ev.animal.ID}
	tx.Where("animal_id = ?", ev.animal.ID).First(&state)
	state.Phys = "inseminated"
	days := 0
	state.ReproDays = &days
	return tx.Save(&state).Error
}

// applyCalving registers a live calf as a new animal and starts a new lactation for the dam.
func applyCalving(tx *gorm.DB, ev *manualEvent) error {
	a, p := ev.animal, ev.payload

	// The count includes the event just inserted.
	var count int64
	tx.Model(&model.Event{}).
		Where("animal_id = ? AND type = 'calving' AND deleted_at IS NULL", a.ID).
		Count(&count)
	lactationNo := int(count)
	p["lactation_no"] = lactationNo

	calves := []map[string]any{}
	if p["calf_alive"] == true {
		calf, err := createCalf(tx, ev)
		if err != nil {
			return err
		}
		calves = append(calves, calf)
	} else {
		calves = append(calves, map[string]any{
			"animal_id": nil, "inv": nil, "sex": nil, "weight_kg": nil, "alive": false,
		})
	}
	p["calves"] = calves

	state := model.AnimalState{AnimalID: a.ID}
	tx.Where("animal_id = ?", a.ID).First(&state)
	state.LactationNo = max(lactationNo, 1)
	state.DIM = new(int)
	state.Phys = "open"
	return tx.Save(&state).Error
}

// createCalf inserts the calf, its optional inventory number and its state.
func createCalf(tx *gorm.DB, ev *manualEvent) (map[string]any, error) {
	p, date := ev.payload, ev.date
	ev.calfID = uuid.NewString()
	sex := stringValue(p["calf_sex"])

	calf := model.Animal{
		ID:          ev.calfID,
		Sex:         sex,
		BirthDate:   &date,
		Origin:      "own",
		DamID:       &ev.animal.ID,
		Name:        nonEmpty(stringValue(p["calf_name"])),
		Status:      "in_herd",
		CreatedFrom: "manual",
	}
	if err := tx.Create(&calf).Error; err != nil {
		return nil, err
	}
	// the calf's own passport starts with its birth, linked to the mother's calving
	sexWord := map[string]string{"female": "тёлочка", "male": "бычок"}[sex]
	birth, _ := json.Marshal(map[string]any{"title": "Рождение", "summary": sexWord, "dam_id": ev.animal.ID})
	if err := tx.Create(&model.Event{
		ID: uuid.NewString(), AnimalID: ev.calfID, Type: "birth", EventDate: date, CreatedAt: time.Now(),
		CreatedBy: ev.user.ID, Source: "manual", Raw: datatypes.JSON(birth), Payload: datatypes.JSON(birth),
		MatchConfidence: "manual",
	}).Error; err != nil {
		return nil, err
	}

	var inv any
	if text := strings.TrimSpace(stringValue(p["calf_inv"])); text != "" {
		n, err := strconv.Atoi(text)
		if err != nil {
			return nil, errors.New("invalid calf inventory number")
		}
		inv = n
		identifier := model.Identifier{
			ID:        uuid.NewString(),
			AnimalID:  ev.calfID,
			Kind:      identInventory,
			Value:     text,
			ValidFrom: &date,
		}
		if err := tx.Create(&identifier).Error; err != nil {
			return nil, err
		}
	}

	var group model.Group
	tx.Where("name = ?", newCalfGroup).First(&group)
	state := model.AnimalState{AnimalID: ev.calfID, Phys: "calf"}
	if sex == "male" {
		state.Phys = "bull_calf"
	}
	if group.ID != "" {
		state.GroupID = &group.ID
	}
	if err := tx.Create(&state).Error; err != nil {
		return nil, err
	}

	return map[string]any{
		"animal_id": ev.calfID,
		"inv":       inv,
		"sex":       sex,
		"name":      nonEmpty(stringValue(p["calf_name"])),
		"weight_kg": p["calf_weight"],
		"alive":     true,
	}, nil
}

// applyTreatment extends the course and the milk withholding period of the animal.
func applyTreatment(tx *gorm.DB, ev *manualEvent, businessDate time.Time) error {
	courseEnd, milkOK := treatmentPeriod(ev.date, ev.payload)
	state, err := loadState(tx, ev.animal.ID)
	if err != nil {
		return err
	}
	if state.TreatmentUntil == nil || courseEnd.After(*state.TreatmentUntil) {
		state.TreatmentUntil = &courseEnd
	}
	if state.MilkWithholdUntil == nil || !milkOK.Before(*state.MilkWithholdUntil) {
		drug := stringValue(ev.payload["drug"])
		diagnosis := stringValue(ev.payload["diagnosis"])
		state.MilkWithholdUntil = &milkOK
		state.MilkWithholdDrug = &drug
		state.MilkWithholdDiagnosis = &diagnosis
		state.MilkWithholdTreatmentID = &ev.event.ID
	}
	state.OnTreatment = state.TreatmentUntil != nil && !state.TreatmentUntil.Before(businessDate)
	return tx.Save(&state).Error
}

// applyMovement moves the animal and remembers the previous group in the payload for undo.
func (h *Handler) applyMovement(tx *gorm.DB, ev *manualEvent) error {
	var group model.Group
	if tx.Where("name = ?", stringValue(ev.payload["to_group"])).First(&group).Error != nil {
		return errors.New("unknown group")
	}
	state, err := loadState(tx, ev.animal.ID)
	if err != nil {
		return err
	}
	ev.payload["from_group"] = h.groupName(state.GroupID)
	state.GroupID = &group.ID
	return tx.Save(&state).Error
}

func applyDisposal(tx *gorm.DB, ev *manualEvent) error {
	status := disposalStatus[stringValue(ev.payload["kind"])]
	res := tx.Model(&model.Animal{}).
		Where("id = ? AND status = 'in_herd'", ev.animal.ID).
		Update("status", status)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return errors.New("animal state changed concurrently")
	}
	return nil
}
