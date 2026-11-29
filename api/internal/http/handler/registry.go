package handler

import (
	"encoding/json"
	"errors"
	"fmt"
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

// Registry: adding an animal by hand (purchase, a calf not recorded at calving, a bull)
// and managing herd groups. An animal is never deleted — disposal moves it to the archive
// (status ≠ in_herd), and every current count, list and group total uses in-herd animals only.

var groupKinds = map[string]bool{
	"calves": true, "heifers": true, "maternity": true, "lactating": true,
	"dry": true, "hospital": true, "quarantine": true,
}

// ---------------------------------------------------------------- new animal

type newAnimalBody struct {
	Sex           string `json:"sex"`
	BirthDate     string `json:"birth_date"`
	Inv           string `json:"inv"`
	INZH          string `json:"inzh"`
	Name          string `json:"name"`
	Breed         string `json:"breed"`
	Group         string `json:"group"`
	Origin        string `json:"origin"`
	OriginCountry string `json:"origin_country"`
	ArrivalDate   string `json:"arrival_date"`
	DamInv        string `json:"dam_inv"`
	SireBullID    string `json:"sire_bull_id"`
	// ClientID: the id the offline client gave the animal (see clientID).
	ClientID string `json:"client_id"`
}

func parseOptionalDate(v string) (*time.Time, error) {
	if strings.TrimSpace(v) == "" {
		return nil, nil
	}
	d, err := time.Parse(time.DateOnly, v)
	if err != nil {
		return nil, err
	}
	return &d, nil
}

func nonEmpty(v string) *string {
	v = strings.TrimSpace(v)
	if v == "" {
		return nil
	}
	return &v
}

// createAnimal: POST /animals.
func (h *Handler) createAnimal(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var b newAnimalBody
	if c.ShouldBindJSON(&b) != nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный JSON")
		return
	}
	cid, hasCID := clientID(b.ClientID)
	if hasCID {
		var prev model.Animal
		if h.db.Where("id = ?", cid).First(&prev).Error == nil {
			c.JSON(http.StatusOK, gin.H{"id": cid, "animal_id": cid, "message": "Животное уже добавлено", "replayed": true})
			return
		}
	}
	fields := map[string]string{}
	today := h.businessDate()

	if b.Sex != "female" && b.Sex != "male" {
		fields["sex"] = "Укажите пол"
	}
	birth, err := parseOptionalDate(b.BirthDate)
	if err != nil || (birth != nil && birth.After(today)) {
		fields["birth_date"] = "Проверьте дату рождения"
	}
	if b.Origin == "" {
		b.Origin = "own"
	}
	if b.Origin != "own" && b.Origin != "purchase" && b.Origin != "import" {
		fields["origin"] = "Проверьте происхождение"
	}
	arrival, err := parseOptionalDate(b.ArrivalDate)
	if err != nil || (arrival != nil && arrival.After(today)) {
		fields["arrival_date"] = "Проверьте дату поступления"
	}
	if b.Origin != "own" && arrival == nil {
		fields["arrival_date"] = "Укажите дату поступления"
	}
	if birth == nil && b.Origin == "own" {
		fields["birth_date"] = "Укажите дату рождения"
	}
	inv := strings.TrimSpace(b.Inv)
	if n, err := strconv.Atoi(inv); err != nil || n <= 0 || len(inv) > 6 {
		fields["inv"] = "Инв. № — число до 6 цифр"
	} else {
		inv = strconv.Itoa(n)
	}
	inzh := ""
	if strings.TrimSpace(b.INZH) != "" {
		inzh = normalizeINZH(b.INZH)
		if !inzhPattern.MatchString(inzh) {
			fields["inzh"] = "ИНЖ — KZT и 9 цифр"
		}
	}
	var group model.Group
	if h.db.Where("name = ?", strings.TrimSpace(b.Group)).First(&group).Error != nil {
		fields["group"] = "Выберите группу"
	}
	if len(fields) > 0 {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля", fields)
		return
	}

	// The number is held from the day the animal appears on the farm.
	from := today
	if arrival != nil {
		from = *arrival
	} else if birth != nil {
		from = *birth
	}
	var busy int64
	h.db.Model(&model.Identifier{}).
		Where("kind = ? AND value = ? AND (valid_to IS NULL OR valid_to >= ?)", identInventory, inv, from).
		Count(&busy)
	if busy > 0 {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля",
			respond.Field("inv", "Инв. № "+inv+" уже занят"))
		return
	}
	if inzh != "" {
		h.db.Model(&model.Identifier{}).Where("kind = ? AND value = ?", identINZH, inzh).Count(&busy)
		if busy > 0 {
			respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля",
				respond.Field("inzh", "ИНЖ "+inzh+" уже есть у другого животного"))
			return
		}
	}

	var damID, sireID, breedID *string
	if d := strings.TrimSpace(b.DamInv); d != "" {
		var ids []string
		h.db.Raw(`SELECT i.animal_id FROM animal_identifiers i JOIN animals a ON a.id = i.animal_id
			WHERE i.kind = 'inventory' AND i.value = ? AND a.sex = 'female'
			ORDER BY i.valid_from DESC LIMIT 1`, d).Pluck("animal_id", &ids)
		if len(ids) == 0 {
			respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля",
				respond.Field("dam_inv", "Корова с инв. № "+d+" не найдена"))
			return
		}
		damID = &ids[0]
	}
	if s := strings.TrimSpace(b.SireBullID); s != "" {
		var n int64
		h.db.Table("bulls").Where("id = ?", s).Count(&n)
		if n == 0 {
			respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля",
				respond.Field("sire_bull_id", "Бык не найден"))
			return
		}
		sireID = &s
	}
	if br := strings.TrimSpace(b.Breed); br != "" {
		var ids []string
		h.db.Table("breeds").Where("lower(name) = lower(?)", br).Pluck("id", &ids)
		if len(ids) > 0 {
			breedID = &ids[0]
		}
	}

	phys := "young"
	switch {
	case group.Kind == "calves" && b.Sex == "male":
		phys = "bull_calf"
	case group.Kind == "calves":
		phys = "calf"
	case b.Sex == "female" && (group.Kind == "lactating" || group.Kind == "maternity" || group.Kind == "hospital"):
		phys = "open"
	case b.Sex == "female" && group.Kind == "dry":
		phys = "dry"
	}

	id := uuid.NewString()
	if hasCID {
		id = cid
	}
	sexWord := map[string]string{"female": "тёлочка", "male": "бычок"}[b.Sex]
	err = h.db.Transaction(func(tx *gorm.DB) error {
		a := model.Animal{
			ID: id, Sex: b.Sex, BirthDate: birth, BreedID: breedID, Name: nonEmpty(b.Name),
			Origin: b.Origin, OriginCountry: nonEmpty(b.OriginCountry), ArrivalDate: arrival,
			DamID: damID, SireBullID: sireID, Status: "in_herd", CreatedFrom: "manual",
			CreatedAt: time.Now(), UpdatedAt: time.Now(),
		}
		if err := tx.Create(&a).Error; err != nil {
			return err
		}
		ids := []model.Identifier{{ID: uuid.NewString(), AnimalID: id, Kind: identInventory, Value: inv, ValidFrom: &from}}
		if inzh != "" {
			ids = append(ids, model.Identifier{ID: uuid.NewString(), AnimalID: id, Kind: identINZH, Value: inzh, ValidFrom: &from})
		}
		if err := tx.Create(&ids).Error; err != nil {
			return err
		}
		if err := tx.Create(&model.AnimalState{AnimalID: id, GroupID: &group.ID, Phys: phys}).Error; err != nil {
			return err
		}
		// birth / arrival start the passport timeline, as for imported animals
		add := func(kind string, on time.Time, payload map[string]any) error {
			raw, _ := json.Marshal(payload)
			return tx.Create(&model.Event{
				ID: uuid.NewString(), AnimalID: id, Type: kind, EventDate: on, CreatedAt: time.Now(),
				CreatedBy: u.ID, Source: "manual", Raw: datatypes.JSON(raw), Payload: datatypes.JSON(raw),
				MatchConfidence: "manual",
			}).Error
		}
		if birth != nil {
			if err := add("birth", *birth, map[string]any{"title": "Рождение", "summary": sexWord}); err != nil {
				return err
			}
		}
		if arrival != nil && b.Origin != "own" {
			summary := map[string]string{"purchase": "покупка", "import": "импорт"}[b.Origin]
			if b.OriginCountry != "" {
				summary += " · " + strings.TrimSpace(b.OriginCountry)
			}
			if err := add("arrival", *arrival, map[string]any{"title": "Поступление", "summary": summary, "group": group.Name}); err != nil {
				return err
			}
		}
		return tx.Create(&model.Audit{
			ID: uuid.NewString(), UserID: &u.ID, At: time.Now(), Entity: "animal", EntityID: id, AnimalID: &id,
			Action: "create", Summary: fmt.Sprintf("Добавлено животное инв. № %s в группу «%s»", inv, group.Name),
		}).Error
	})
	if err != nil {
		respond.Error(c, http.StatusConflict, "conflict", "Не удалось сохранить: номер или ИНЖ уже заняты")
		return
	}
	c.JSON(http.StatusCreated, gin.H{
		"id": id, "animal_id": id,
		"message": fmt.Sprintf("Инв. № %s добавлен в группу «%s»", inv, group.Name),
	})
}

// ---------------------------------------------------------------- groups

type groupRow struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Kind    string `json:"kind"`
	Sort    int    `json:"sort"`
	Animals int    `json:"animals"`
}

func (h *Handler) groupsList(c *gin.Context) {
	var rows []groupRow
	h.db.Raw(`SELECT g.id, g.name, g.kind, g.sort,
			(SELECT count(*) FROM animal_state s JOIN animals a ON a.id = s.animal_id
				WHERE s.group_id = g.id AND a.status = 'in_herd') AS animals
		FROM groups g ORDER BY g.sort, g.name`).Scan(&rows)
	if rows == nil {
		rows = []groupRow{}
	}
	c.JSON(http.StatusOK, rows)
}

func (h *Handler) groupAudit(tx *gorm.DB, u model.User, g model.Group, action, summary string) error {
	return tx.Create(&model.Audit{
		ID: uuid.NewString(), UserID: &u.ID, At: time.Now(), Entity: "group", EntityID: g.ID,
		Action: action, Summary: summary,
	}).Error
}

func validGroup(name, kind string) map[string]string {
	fields := map[string]string{}
	if n := len([]rune(strings.TrimSpace(name))); n == 0 || n > 60 {
		fields["name"] = "Название от 1 до 60 символов"
	}
	if !groupKinds[kind] {
		fields["kind"] = "Выберите тип группы"
	}
	return fields
}

func (h *Handler) createGroup(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var b struct{ Name, Kind string }
	if c.ShouldBindJSON(&b) != nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный JSON")
		return
	}
	b.Name = strings.TrimSpace(b.Name)
	if f := validGroup(b.Name, b.Kind); len(f) > 0 {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля", f)
		return
	}
	var maxSort int
	h.db.Raw("SELECT coalesce(max(sort), 0) FROM groups").Scan(&maxSort)
	g := model.Group{ID: uuid.NewString(), Name: b.Name, Kind: b.Kind, Sort: maxSort + 1}
	err := h.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&g).Error; err != nil {
			return err
		}
		return h.groupAudit(tx, u, g, "create", "Создана группа «"+g.Name+"»")
	})
	if err != nil {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля",
			respond.Field("name", "Группа с таким названием уже есть"))
		return
	}
	c.JSON(http.StatusCreated, groupRow{ID: g.ID, Name: g.Name, Kind: g.Kind, Sort: g.Sort})
}

func (h *Handler) updateGroup(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var g model.Group
	if h.db.First(&g, "id = ?", c.Param("id")).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Группа не найдена")
		return
	}
	var b struct {
		Name *string `json:"name"`
		Kind *string `json:"kind"`
	}
	if c.ShouldBindJSON(&b) != nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный JSON")
		return
	}
	before := g.Name
	if b.Name != nil {
		g.Name = strings.TrimSpace(*b.Name)
	}
	if b.Kind != nil {
		g.Kind = *b.Kind
	}
	if f := validGroup(g.Name, g.Kind); len(f) > 0 {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля", f)
		return
	}
	err := h.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&model.Group{}).Where("id = ?", g.ID).
			Updates(map[string]any{"name": g.Name, "kind": g.Kind}).Error; err != nil {
			return err
		}
		summary := "Изменена группа «" + g.Name + "»"
		if before != g.Name {
			summary = "Группа «" + before + "» переименована в «" + g.Name + "»"
		}
		return h.groupAudit(tx, u, g, "update", summary)
	})
	if err != nil {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля",
			respond.Field("name", "Группа с таким названием уже есть"))
		return
	}
	c.JSON(http.StatusOK, groupRow{ID: g.ID, Name: g.Name, Kind: g.Kind, Sort: g.Sort})
}

var errGroupNotEmpty = errors.New("group has animals")

func (h *Handler) deleteGroup(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var g model.Group
	if h.db.First(&g, "id = ?", c.Param("id")).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Группа не найдена")
		return
	}
	var inHerd int64
	err := h.db.Transaction(func(tx *gorm.DB) error {
		tx.Raw(`SELECT count(*) FROM animal_state s JOIN animals a ON a.id = s.animal_id
			WHERE s.group_id = ? AND a.status = 'in_herd'`, g.ID).Scan(&inHerd)
		if inHerd > 0 {
			return errGroupNotEmpty
		}
		// archived animals keep their history; their last group just stops being a live group
		if err := tx.Exec("UPDATE animal_state SET group_id = NULL WHERE group_id = ?", g.ID).Error; err != nil {
			return err
		}
		if err := tx.Delete(&model.Group{}, "id = ?", g.ID).Error; err != nil {
			return err
		}
		return h.groupAudit(tx, u, g, "delete", "Удалена группа «"+g.Name+"»")
	})
	if errors.Is(err, errGroupNotEmpty) {
		respond.Error(c, http.StatusConflict, "group_not_empty",
			fmt.Sprintf("В группе %d гол. — сначала переведите их в другую группу", inHerd))
		return
	}
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось удалить группу")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ---------------------------------------------------------------- edit animal

// updateAnimal: PATCH /animals/:id — corrects the passport card (name, sex, dates, numbers,
// breed, parents). A changed number or INZH is treated as a correction of the current record;
// the journal keeps the old and new values. Groups change through a movement, status through disposal.
func (h *Handler) updateAnimal(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var a model.Animal
	if h.db.First(&a, "id = ?", c.Param("id")).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Животное не найдено")
		return
	}
	var b struct {
		Name          *string `json:"name"`
		Sex           *string `json:"sex"`
		BirthDate     *string `json:"birth_date"`
		Breed         *string `json:"breed"`
		Inv           *string `json:"inv"`
		INZH          *string `json:"inzh"`
		DamInv        *string `json:"dam_inv"`
		SireBullID    *string `json:"sire_bull_id"`
		OriginCountry *string `json:"origin_country"`
	}
	if c.ShouldBindJSON(&b) != nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный JSON")
		return
	}
	today := h.businessDate()
	fields := map[string]string{}
	before, after := map[string]any{}, map[string]any{}
	changed := []string{}
	note := func(key, label string, old, new any) {
		if fmt.Sprint(old) == fmt.Sprint(new) {
			return
		}
		before[key], after[key] = old, new
		changed = append(changed, label)
	}
	str := func(p *string) string {
		if p == nil {
			return ""
		}
		return *p
	}

	if b.Name != nil {
		v := strings.TrimSpace(*b.Name)
		if len([]rune(v)) > 60 {
			fields["name"] = "Кличка до 60 символов"
		}
		note("name", "кличка", str(a.Name), v)
		a.Name = nonEmpty(v)
	}
	if b.Sex != nil {
		if *b.Sex != "female" && *b.Sex != "male" {
			fields["sex"] = "Укажите пол"
		}
		note("sex", "пол", a.Sex, *b.Sex)
		a.Sex = *b.Sex
	}
	if b.BirthDate != nil {
		d, err := parseOptionalDate(*b.BirthDate)
		if err != nil || (d != nil && d.After(today)) {
			fields["birth_date"] = "Проверьте дату рождения"
		}
		old := ""
		if a.BirthDate != nil {
			old = formatDate(*a.BirthDate)
		}
		note("birth_date", "дата рождения", old, strings.TrimSpace(*b.BirthDate))
		a.BirthDate = d
	}
	if b.OriginCountry != nil {
		note("origin_country", "страна происхождения", str(a.OriginCountry), strings.TrimSpace(*b.OriginCountry))
		a.OriginCountry = nonEmpty(*b.OriginCountry)
	}
	if b.Breed != nil {
		old := ""
		if n, ok := h.breedName(a.BreedID).(string); ok {
			old = n
		}
		v := strings.TrimSpace(*b.Breed)
		a.BreedID = nil
		if v != "" {
			var ids []string
			h.db.Table("breeds").Where("lower(name) = lower(?)", v).Pluck("id", &ids)
			if len(ids) == 0 {
				fields["breed"] = "Выберите породу из справочника"
			} else {
				a.BreedID = &ids[0]
			}
		}
		note("breed", "порода", old, v)
	}
	if b.DamInv != nil {
		v := strings.TrimSpace(*b.DamInv)
		oldDam := ""
		if a.DamID != nil {
			oldDam = h.lastIdentifier(*a.DamID, identInventory, today)
		}
		if v != oldDam {
			a.DamID = nil
			if v != "" {
				var ids []string
				h.db.Raw(`SELECT i.animal_id FROM animal_identifiers i JOIN animals x ON x.id = i.animal_id
					WHERE i.kind = 'inventory' AND i.value = ? AND x.sex = 'female' AND x.id <> ?
					ORDER BY i.valid_from DESC LIMIT 1`, v, a.ID).Pluck("animal_id", &ids)
				if len(ids) == 0 {
					fields["dam_inv"] = "Корова с инв. № " + v + " не найдена"
				} else {
					a.DamID = &ids[0]
				}
			}
			note("dam_inv", "мать", oldDam, v)
		}
	}
	if b.SireBullID != nil {
		v := strings.TrimSpace(*b.SireBullID)
		if v != "" {
			var n int64
			h.db.Table("bulls").Where("id = ?", v).Count(&n)
			if n == 0 {
				fields["sire_bull_id"] = "Бык не найден"
			}
		}
		note("sire_bull_id", "отец", str(a.SireBullID), v)
		a.SireBullID = nonEmpty(v)
	}

	// identifiers: correct the current record, or add one when the animal has none
	type idChange struct{ kind, value, label string }
	var idChanges []idChange
	if b.Inv != nil {
		v := strings.TrimSpace(*b.Inv)
		if n, err := strconv.Atoi(v); err != nil || n <= 0 || len(v) > 6 {
			fields["inv"] = "Инв. № — число до 6 цифр"
		} else if v = strconv.Itoa(n); v != h.lastIdentifier(a.ID, identInventory, today) {
			idChanges = append(idChanges, idChange{identInventory, v, "инв. №"})
		}
	}
	if b.INZH != nil && strings.TrimSpace(*b.INZH) != "" {
		v := normalizeINZH(*b.INZH)
		if !inzhPattern.MatchString(v) {
			fields["inzh"] = "ИНЖ — KZT и 9 цифр"
		} else if v != h.lastIdentifier(a.ID, identINZH, today) {
			idChanges = append(idChanges, idChange{identINZH, v, "ИНЖ"})
		}
	}
	if len(fields) > 0 {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля", fields)
		return
	}

	start := today
	if a.ArrivalDate != nil {
		start = *a.ArrivalDate
	} else if a.BirthDate != nil {
		start = *a.BirthDate
	}
	for _, ch := range idChanges {
		var cur model.Identifier
		hasCur := h.db.Where("animal_id = ? AND kind = ?", a.ID, ch.kind).Order("valid_from DESC").First(&cur).Error == nil
		from := start
		if hasCur && cur.ValidFrom != nil {
			from = *cur.ValidFrom
		}
		var busy int64
		q := h.db.Model(&model.Identifier{}).Where("kind = ? AND value = ? AND animal_id <> ?", ch.kind, ch.value, a.ID)
		if ch.kind == identInventory {
			q = q.Where("valid_to IS NULL OR valid_to >= ?", from)
		}
		q.Count(&busy)
		if busy > 0 {
			key := map[string]string{identInventory: "inv", identINZH: "inzh"}[ch.kind]
			respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте поля",
				respond.Field(key, ch.value+" уже записан за другим животным"))
			return
		}
		old := ""
		if hasCur {
			old = cur.Value
		}
		note(ch.kind, ch.label, old, ch.value)
	}
	if len(changed) == 0 {
		c.JSON(http.StatusOK, gin.H{"id": a.ID, "message": "Изменений нет"})
		return
	}

	beforeJSON, _ := json.Marshal(before)
	afterJSON, _ := json.Marshal(after)
	err := h.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&model.Animal{}).Where("id = ?", a.ID).Updates(map[string]any{
			"name": a.Name, "sex": a.Sex, "birth_date": a.BirthDate, "breed_id": a.BreedID,
			"dam_id": a.DamID, "sire_bull_id": a.SireBullID, "origin_country": a.OriginCountry,
			"updated_at": time.Now(),
		}).Error; err != nil {
			return err
		}
		for _, ch := range idChanges {
			var cur model.Identifier
			if tx.Where("animal_id = ? AND kind = ?", a.ID, ch.kind).Order("valid_from DESC").First(&cur).Error == nil {
				if err := tx.Model(&cur).Update("value", ch.value).Error; err != nil {
					return err
				}
				continue
			}
			from := start
			if err := tx.Create(&model.Identifier{
				ID: uuid.NewString(), AnimalID: a.ID, Kind: ch.kind, Value: ch.value, ValidFrom: &from,
			}).Error; err != nil {
				return err
			}
			if ch.kind == identINZH {
				if err := tx.Exec("DELETE FROM animal_gaps WHERE animal_id = ? AND code = 'no_inzh'", a.ID).Error; err != nil {
					return err
				}
			}
		}
		return tx.Create(&model.Audit{
			ID: uuid.NewString(), UserID: &u.ID, At: time.Now(), Entity: "animal", EntityID: a.ID, AnimalID: &a.ID,
			Action: "update", Summary: "Изменены данные: " + strings.Join(changed, ", "),
			Before: datatypes.JSON(beforeJSON), After: datatypes.JSON(afterJSON),
		}).Error
	})
	if err != nil {
		respond.Error(c, http.StatusConflict, "conflict", "Не удалось сохранить: номер или ИНЖ уже заняты")
		return
	}
	h.refreshPredictionsAsync(a.ID)
	c.JSON(http.StatusOK, gin.H{"id": a.ID, "message": "Изменены данные: " + strings.Join(changed, ", ")})
}
