package handler

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"time"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// Printable passport, public verification links and the landing page summary.

// certificate is the printable passport used for veterinary control and sale.
func (h *Handler) certificate(c *gin.Context) {
	a, ok := h.requireAnimal(c)
	if !ok {
		return
	}

	var procedures, treatments []model.Event
	h.db.Where("animal_id = ? AND type = 'vet_procedure' AND deleted_at IS NULL", a.ID).
		Order("event_date DESC").Find(&procedures)
	h.db.Where("animal_id = ? AND type = 'treatment' AND event_date >= ? AND deleted_at IS NULL",
		a.ID, h.businessDate().AddDate(-1, 0, 0)).
		Order("event_date DESC").Find(&treatments)

	tests, vaccinations := []gin.H{}, []gin.H{}
	for _, e := range procedures {
		dto := procedureDTO(e)
		switch dto["kind"] {
		case "test":
			tests = append(tests, dto)
		case "vaccination":
			vaccinations = append(vaccinations, dto)
		}
	}
	diseases := []gin.H{}
	for _, e := range treatments {
		diseases = append(diseases, treatmentDTO(e))
	}
	calvings := h.calvingsDTO(a.ID)

	var publicToken any
	var link model.PublicLink
	if h.db.Where("animal_id = ? AND revoked_at IS NULL", a.ID).First(&link).Error == nil {
		if token, err := auth.DecryptPublicToken(h.cfg.JWTSecret, link.TokenCiphertext); err == nil {
			publicToken = token
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"generated_at": time.Now(),
		"animal":       h.animalDTO(a),
		"tests":        tests,
		"vaccinations": vaccinations,
		"diseases_12m": diseases,
		"calvings":     calvings,
		"productivity": gin.H{"lactations": len(calvings), "avg_305": nil, "last_305": nil},
		"public_token": publicToken,
	})
}

func (h *Handler) createPublicLink(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	a, ok := h.requireAnimal(c)
	if !ok {
		return
	}

	var existing model.PublicLink
	if h.db.Where("animal_id = ? AND revoked_at IS NULL", a.ID).First(&existing).Error == nil {
		respond.Error(c, http.StatusConflict, "link_exists",
			"Для животного уже выпущена ссылка; сначала отзовите её")
		return
	}

	token, err := auth.NewPublicToken()
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось создать ссылку")
		return
	}
	ciphertext, err := auth.EncryptPublicToken(h.cfg.JWTSecret, token)
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось защитить ссылку")
		return
	}

	link := model.PublicLink{
		ID:              uuid.NewString(),
		AnimalID:        a.ID,
		TokenHash:       auth.HashPublicToken(token),
		TokenCiphertext: ciphertext,
		CreatedBy:       u.ID,
		CreatedAt:       time.Now(),
	}
	if h.db.Create(&link).Error != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось сохранить ссылку")
		return
	}
	h.writeAudit(model.Audit{
		ID:       uuid.NewString(),
		UserID:   &u.ID,
		At:       time.Now(),
		Entity:   "public_link",
		EntityID: link.ID,
		AnimalID: &a.ID,
		Action:   "create",
		Summary:  "Выпущена публичная ссылка проверки",
	})
	c.JSON(http.StatusCreated, gin.H{"token": token})
}

func (h *Handler) revokePublicLink(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	animalID := c.Param("id")
	now := time.Now()

	res := h.db.Model(&model.PublicLink{}).
		Where("animal_id = ? AND revoked_at IS NULL", animalID).
		Update("revoked_at", now)
	if res.Error != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось отозвать ссылку")
		return
	}
	if res.RowsAffected == 0 {
		respond.Error(c, http.StatusNotFound, "not_found", "Активная ссылка не найдена")
		return
	}
	h.writeAudit(model.Audit{
		ID:       uuid.NewString(),
		UserID:   &u.ID,
		At:       now,
		Entity:   "public_link",
		EntityID: animalID,
		AnimalID: &animalID,
		Action:   "delete",
		Summary:  "Ссылка проверки отозвана",
	})
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// publicVerify is opened from the QR code; it shows identity and recent vet procedures only.
func (h *Handler) publicVerify(c *gin.Context) {
	var link model.PublicLink
	hash := auth.HashPublicToken(c.Param("token"))
	if h.db.Where("token_hash = ? AND revoked_at IS NULL", hash).First(&link).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Ссылка недействительна или отозвана")
		return
	}
	var a model.Animal
	if h.db.First(&a, "id = ?", link.AnimalID).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Животное не найдено")
		return
	}
	date := h.businessDate()
	item := h.listItem(a)

	var damText any
	if a.DamID != nil {
		var dam model.Animal
		if h.db.First(&dam, "id = ?", *a.DamID).Error == nil {
			label := h.activeIdentifier(dam.ID, identINZH, date)
			if label == "" {
				label = fmt.Sprint("инв. № ", h.listItem(dam)["inv"])
			}
			damText = label
			if dam.Name != nil {
				damText = fmt.Sprint(label, " · ", *dam.Name)
			}
		}
	}

	var sireText any
	if a.SireBullID != nil {
		var bull struct {
			Name string
			Code string
		}
		h.db.Table("bulls").Select("name, code").Where("id = ?", *a.SireBullID).Scan(&bull)
		if bull.Name != "" {
			sireText = fmt.Sprintf("%s (%s)", bull.Name, bull.Code)
		}
	}

	var events []model.Event
	h.db.Where("animal_id = ? AND type = 'vet_procedure' AND event_date >= ? AND deleted_at IS NULL",
		a.ID, date.AddDate(-1, 0, 0)).
		Order("event_date DESC").Find(&events)
	procedures := []gin.H{}
	for _, e := range events {
		p := eventPayload(e)
		procedures = append(procedures, gin.H{
			"date":      formatDate(e.EventDate),
			"procedure": p["procedure"],
			"result":    p["result"],
			"batch_no":  p["batch_no"],
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"inzh":           item["inzh"],
		"inv":            item["inv"],
		"sex":            a.Sex,
		"breed":          item["breed"],
		"birth_date":     asDate(a.BirthDate),
		"status":         a.Status,
		"dam":            damText,
		"sire":           sireText,
		"procedures_12m": procedures,
		"generated_at":   time.Now(),
	})
}

// landingGroups are the groups shown on the public landing page.
var landingGroups = []string{"Нетели", "Дойное 2", "Дойное 1", "Раздой"}

type sheetStat struct {
	Rows     int64 `json:"rows"`
	Accepted int64 `json:"accepted"`
	Fixed    int64 `json:"fixed"`
	Review   int64 `json:"review"`
}

type importStats struct {
	Totals sheetStat   `json:"totals"`
	Sheets []sheetStat `json:"sheets"`
}

// publicOverview returns only aggregate statistics for the unauthenticated landing page.
// An empty database yields zeros; no demo values are substituted.
func (h *Handler) publicOverview(c *gin.Context) {
	internalError := func(message string) {
		respond.Error(c, http.StatusInternalServerError, "internal", message)
	}

	var herd struct {
		Animals   int64
		InHerd    int64
		Lactating int64
	}
	err := h.db.Raw(`SELECT
			count(*) AS animals,
			count(*) FILTER (WHERE a.status = 'in_herd') AS in_herd,
			count(*) FILTER (WHERE a.status = 'in_herd' AND s.dim IS NOT NULL) AS lactating
		FROM animals a
		LEFT JOIN animal_state s ON s.animal_id = a.id`).Scan(&herd).Error
	if err != nil {
		internalError("Не удалось загрузить публичную сводку")
		return
	}

	var counts []struct {
		Type  string
		Count int64
	}
	err = h.db.Raw(`SELECT type, count(*) AS count FROM animal_events
		WHERE deleted_at IS NULL GROUP BY type`).Scan(&counts).Error
	if err != nil {
		internalError("Не удалось загрузить публичную сводку")
		return
	}
	var events int64
	byType := map[string]int64{}
	for _, v := range counts {
		events += v.Count
		byType[v.Type] = v.Count
	}

	var periodFrom string
	err = h.db.Raw(`SELECT coalesce(to_char(min(event_date), 'YYYY-MM-DD'), '') FROM animal_events
		WHERE type = 'milk_test' AND deleted_at IS NULL`).Scan(&periodFrom).Error
	if err != nil {
		internalError("Не удалось загрузить период данных")
		return
	}

	var milkWithhold int64
	err = h.db.Model(&model.AnimalState{}).
		Joins("JOIN animals a ON a.id = animal_state.animal_id").
		Where("a.status = 'in_herd' AND animal_state.milk_withhold_until >= ?", h.businessDate()).
		Count(&milkWithhold).Error
	if err != nil {
		internalError("Не удалось загрузить сводку ограничений по молоку")
		return
	}

	var calvesFromLog int64
	if err := h.db.Model(&model.Animal{}).Where("created_from = 'calving_log'").Count(&calvesFromLog).Error; err != nil {
		internalError("Не удалось загрузить сводку по телятам")
		return
	}

	imported, err := h.latestImportStats()
	if err != nil {
		internalError("Не удалось загрузить статистику импорта")
		return
	}

	drugs, err := h.withdrawalDrugs()
	if err != nil {
		internalError("Не удалось загрузить справку о сроках препаратов")
		return
	}

	pregnantByGroup := make([]gin.H, 0, len(landingGroups))
	for _, name := range landingGroups {
		var g struct {
			Total    int64
			Pregnant int64
		}
		err := h.db.Raw(`SELECT
				count(a.id) AS total,
				count(a.id) FILTER (WHERE s.phys = 'pregnant') AS pregnant
			FROM groups gr
			LEFT JOIN animal_state s ON s.group_id = gr.id
			LEFT JOIN animals a ON a.id = s.animal_id AND a.status = 'in_herd'
			WHERE gr.name = ?`, name).Scan(&g).Error
		if err != nil {
			internalError("Не удалось загрузить распределение по группам")
			return
		}
		pregnantByGroup = append(pregnantByGroup, gin.H{"group": name, "total": g.Total, "pregnant": g.Pregnant})
	}

	c.JSON(http.StatusOK, gin.H{
		"animals":             herd.Animals,
		"in_herd":             herd.InHerd,
		"lactating":           herd.Lactating,
		"sheets":              len(imported.Sheets),
		"rows":                imported.Totals.Rows,
		"fixed":               imported.Totals.Fixed,
		"review":              imported.Totals.Review,
		"accepted":            imported.Totals.Accepted,
		"events":              events,
		"milk_tests":          byType[model.EventMilkTest],
		"vet_procedures":      byType[model.EventVetProcedure],
		"treatments":          byType[model.EventTreatment],
		"period_from":         nilIfEmpty(periodFrom),
		"period_to":           h.asOfDate,
		"from_calving_log":    calvesFromLog,
		"milk_withhold_now":   milkWithhold,
		"milk_withhold_drugs": drugs,
		"pregnant_by_group":   pregnantByGroup,
	})
}

// latestImportStats reads the stats of the last finished import; totals are summed
// from sheets when the batch did not store them.
func (h *Handler) latestImportStats() (importStats, error) {
	var stats importStats
	var batch model.ImportBatch
	err := h.db.Where("status = 'done'").Order("started_at DESC").First(&batch).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return stats, nil
	}
	if err != nil {
		return stats, err
	}
	_ = json.Unmarshal(batch.Stats, &stats)
	if stats.Totals.Rows == 0 {
		for _, s := range stats.Sheets {
			stats.Totals.Rows += s.Rows
			stats.Totals.Accepted += s.Accepted
			stats.Totals.Fixed += s.Fixed
			stats.Totals.Review += s.Review
		}
	}
	return stats, nil
}

// withdrawalDrugs lists distinct "drug — N дн." pairs seen in treatments.
func (h *Handler) withdrawalDrugs() ([]string, error) {
	var treatments []model.Event
	if err := h.db.Where("type = 'treatment' AND deleted_at IS NULL").Find(&treatments).Error; err != nil {
		return nil, err
	}
	set := map[string]struct{}{}
	for _, e := range treatments {
		p := eventPayload(e)
		drug := stringValue(p["drug"])
		withdrawal := intValue(p["milk_withdrawal_days"])
		if drug != "" && withdrawal > 0 {
			set[fmt.Sprintf("%s — %d дн.", drug, withdrawal)] = struct{}{}
		}
	}
	drugs := make([]string, 0, len(set))
	for drug := range set {
		drugs = append(drugs, drug)
	}
	sort.Strings(drugs)
	return drugs, nil
}
