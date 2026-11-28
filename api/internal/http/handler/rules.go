package handler

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/config"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// Integration with the internal Python rules service (SCC and reproduction signals).
// See docs/BACKEND_MODULES.md.

// Snapshot size limits; a larger herd fails loudly instead of being truncated.
const (
	maxRuleAnimals = 10000
	maxRuleEvents  = 100000
	maxRuleReviews = 100000
)

// ruleEventTypes are the event types the rules service reads.
var ruleEventTypes = []string{
	model.EventMilkTest, model.EventInsemination, model.EventPregnancyCheck, model.EventCalving,
}

// NewRulesClient returns nil when ML_SERVICE_URL is not set (the Go rules are used then).
func NewRulesClient(cfg config.Config) (*mlclient.Client, error) {
	if cfg.MLServiceURL == "" {
		return nil, nil
	}
	return mlclient.New(cfg.MLServiceURL, cfg.MLServiceToken)
}

type ruleAnimal struct {
	ID                    string
	Name                  *string
	Inventory             string
	GroupName             *string
	DIM                   *int
	MilkWithholdUntil     *time.Time
	MilkWithholdDrug      *string
	MilkWithholdDiagnosis *string
}

type rulesSnapshot struct {
	Input   mlclient.Snapshot
	Animals []ruleAnimal
	Overdue map[string][]string
}

const ruleAnimalsQuery = `
	SELECT a.id, a.name, i.value AS inventory, g.name AS group_name, s.dim,
		s.milk_withhold_until, s.milk_withhold_drug, s.milk_withhold_diagnosis
	FROM animals a
	LEFT JOIN animal_state s ON s.animal_id = a.id
	LEFT JOIN groups g ON g.id = s.group_id
	LEFT JOIN LATERAL (
		SELECT value FROM animal_identifiers
		WHERE animal_id = a.id AND kind = 'inventory'
			AND valid_from <= ? AND (valid_to IS NULL OR valid_to >= ?)
		ORDER BY valid_from DESC
		LIMIT 1
	) i ON true
	WHERE a.status = 'in_herd'
		AND (a.birth_date IS NULL OR a.birth_date <= ?)
		AND (a.arrival_date IS NULL OR a.arrival_date <= ?)
	ORDER BY a.id
	LIMIT ?`

// readRulesSnapshot reads every input from one read-only PostgreSQL snapshot. No customer
// records come from the browser and no result changes an event, treatment or task status.
func (h *Handler) readRulesSnapshot(ctx context.Context) (*rulesSnapshot, error) {
	asOf := h.asOf()
	result := &rulesSnapshot{
		Input: mlclient.Snapshot{
			ContractVersion: mlclient.ContractVersion,
			AsOf:            asOf,
			Animals:         []mlclient.Animal{},
			Events:          []mlclient.Event{},
		},
		Overdue: map[string][]string{},
	}

	read := func(tx *gorm.DB) error {
		err := tx.Raw(ruleAnimalsQuery, asOf, asOf, asOf, asOf, maxRuleAnimals+1).Scan(&result.Animals).Error
		if err != nil {
			return err
		}
		if len(result.Animals) > maxRuleAnimals {
			return errors.New("rules animal limit exceeded")
		}

		ids := []string{}
		index := map[string]int{}
		for _, a := range result.Animals {
			index[a.ID] = len(ids)
			ids = append(ids, a.ID)
			result.Input.Animals = append(result.Input.Animals, mlclient.Animal{ID: a.ID, ReviewIDs: []string{}})
		}
		if len(ids) == 0 {
			return nil
		}

		var events []model.Event
		err = tx.Select("id, animal_id, type, event_date, payload, match_confidence").
			Where("animal_id IN ? AND type IN ? AND event_date <= ? AND deleted_at IS NULL",
				ids, ruleEventTypes, asOf).
			Order("animal_id, event_date, id").
			Limit(maxRuleEvents + 1).
			Find(&events).Error
		if err != nil {
			return err
		}
		if len(events) > maxRuleEvents {
			return errors.New("rules event limit exceeded")
		}
		for _, e := range events {
			result.Input.Events = append(result.Input.Events, mlclient.Event{
				ID:             e.ID,
				AnimalID:       e.AnimalID,
				Type:           e.Type,
				EventDate:      formatDate(e.EventDate),
				Payload:        json.RawMessage(e.Payload),
				ReviewRequired: e.MatchConfidence == "inferred",
			})
		}

		var issues []struct {
			ID       string
			AnimalID string
		}
		err = tx.Table("import_issues").
			Select("id, animal_id").
			Where("animal_id IN ? AND status = 'open'", ids).
			Order("id").
			Limit(maxRuleReviews + 1).
			Scan(&issues).Error
		if err != nil {
			return err
		}
		if len(issues) > maxRuleReviews {
			return errors.New("rules review limit exceeded")
		}
		for _, issue := range issues {
			i := index[issue.AnimalID]
			result.Input.Animals[i].ReviewIDs = append(result.Input.Animals[i].ReviewIDs, issue.ID)
		}

		var gaps []struct {
			AnimalID string
			Detail   string
		}
		err = tx.Table("animal_gaps").
			Select("animal_id, detail").
			Where("animal_id IN ? AND code = 'overdue_test'", ids).
			Order("animal_id, detail").
			Scan(&gaps).Error
		if err != nil {
			return err
		}
		for _, gap := range gaps {
			result.Overdue[gap.AnimalID] = append(result.Overdue[gap.AnimalID], gap.Detail)
		}
		return nil
	}

	err := h.db.WithContext(ctx).Transaction(read, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return result, err
}

// canReadSignal applies the role matrix to a rule: SCC is veterinary data, expected calving
// is also visible to operators, everything else is reproduction data.
func canReadSignal(role, rule string) bool {
	switch rule {
	case "high_scc":
		return auth.Can(role, "vet:read")
	case "expected_calving":
		return auth.Can(role, "repro:read") || auth.Can(role, "calvings:write")
	default:
		return auth.Can(role, "repro:read")
	}
}

// filterRulesResult drops signals, task proposals and review items the role may not see.
// A task built from several rules is shown only if every rule is readable.
func filterRulesResult(result *mlclient.Result, role string) {
	signals := []mlclient.Signal{}
	allowedAnimals := map[string]bool{}
	allowedEvidence := map[string]bool{}
	for _, s := range result.Signals {
		if !canReadSignal(role, s.Rule) {
			continue
		}
		signals = append(signals, s)
		allowedAnimals[s.AnimalID] = true
		for _, id := range s.EvidenceIDs {
			allowedEvidence[id] = true
		}
	}
	result.Signals = signals

	tasks := []map[string]any{}
	for _, task := range result.TaskProposals {
		rules, ok := task["source_rules"].([]any)
		allowed := ok && len(rules) > 0
		for _, raw := range rules {
			if rule, ok := raw.(string); !ok || !canReadSignal(role, rule) {
				allowed = false
			}
		}
		if allowed {
			tasks = append(tasks, task)
		}
	}
	result.TaskProposals = tasks

	review := []map[string]any{}
	for _, r := range result.InputReview {
		animal, _ := r["animal_id"].(string)
		id, _ := r["record_id"].(string)
		if allowedAnimals[animal] && allowedEvidence[id] {
			review = append(review, r)
		}
	}
	result.InputReview = review
}

// calculateRules reads the snapshot, calls the service and filters the result by role.
// Any failure of a configured service is a visible 503, never a silent fallback.
func (h *Handler) calculateRules(c *gin.Context) (*rulesSnapshot, *mlclient.Result, bool) {
	unavailable := func(message string) {
		respond.Error(c, http.StatusServiceUnavailable, "rules_unavailable", message)
	}
	if h.rules == nil {
		unavailable("Сервис расчёта сигналов не подключён")
		return nil, nil, false
	}
	snapshot, err := h.readRulesSnapshot(c.Request.Context())
	if err != nil {
		h.log.Error("rules snapshot failed", "request_id", c.GetString("request_id"), "error", err)
		unavailable("Не удалось подготовить данные для расчёта сигналов")
		return nil, nil, false
	}
	result, err := h.rules.Evaluate(c.Request.Context(), snapshot.Input)
	if err != nil {
		h.log.Error("rules evaluation failed", "request_id", c.GetString("request_id"), "error", err)
		unavailable("Расчёт сигналов временно недоступен. Повторите запрос")
		return nil, nil, false
	}
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return nil, nil, false
	}
	filterRulesResult(result, u.Role)
	return snapshot, result, true
}

// signalProposals returns signals, their grounds and task proposals. Nothing is persisted.
func (h *Handler) signalProposals(c *gin.Context) {
	_, result, ok := h.calculateRules(c)
	if ok {
		c.Header("Cache-Control", "no-store")
		c.JSON(http.StatusOK, result)
	}
}

// integratedToday uses the Python rules when configured and the Go lists otherwise.
func (h *Handler) integratedToday(c *gin.Context) {
	if h.rules == nil {
		c.Header("X-Rules-Engine", "legacy-go")
		h.today(c)
		return
	}
	snapshot, result, ok := h.calculateRules(c)
	if !ok {
		return
	}
	u, _ := middleware.CurrentUser(c)
	c.Header("X-Rules-Engine", "python")
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{
		"as_of": h.asOf(),
		"lists": withDryOff(rulesTodayLists(snapshot, result, u.Role, h.businessDate()),
			h.dryOffList(u.Role, h.businessDate())),
		"rules_source":    "python",
		"signals_version": result.SignalsVersion,
		"policy_source":   result.PolicySource,
		"tasks_persisted": false,
		"milk_source":     "legacy_planned_dates_not_clinical_clearance",
	})
}

func ruleReason(s mlclient.Signal) string {
	if s.State == "review_required" {
		return "Требуется проверка истории"
	}
	for _, code := range s.ReasonCodes {
		switch code {
		case "single_elevated_scc_recheck":
			return "Повторить измерение; устойчивое повышение не подтверждено"
		case "new_scc_elevation":
			return "Новое повышение SCC"
		case "consecutive_elevated_scc":
			return "Последовательные повышенные измерения"
		}
	}
	return strings.Join(s.ReasonCodes, ", ")
}

var ruleLabels = map[string]string{
	"high_scc":         "SCC",
	"pregnancy_check":  "УЗИ",
	"repeat_breeders":  "осеменения",
	"expected_calving": "отёл",
}

// rulesTodayLists turns rule signals into the "Today" lists for the role.
func rulesTodayLists(snapshot *rulesSnapshot, result *mlclient.Result, role string, date time.Time) []gin.H {
	animals := map[string]ruleAnimal{}
	for _, a := range snapshot.Animals {
		animals[a.ID] = a
	}
	row := func(id string, cells gin.H) gin.H {
		a := animals[id]
		var inv any
		if n, err := strconv.Atoi(a.Inventory); err == nil {
			inv = n
		}
		return gin.H{"animal_id": id, "inv": inv, "name": a.Name, "group": a.GroupName, "cells": cells}
	}

	// Planned milk dates are still computed by Go; this is not a clinical clearance.
	milk := []gin.H{}
	for _, a := range snapshot.Animals {
		if a.MilkWithholdUntil == nil || a.MilkWithholdUntil.Before(date) {
			continue
		}
		milk = append(milk, row(a.ID, gin.H{
			"drug":      a.MilkWithholdDrug,
			"diagnosis": a.MilkWithholdDiagnosis,
			"until":     formatDate(*a.MilkWithholdUntil),
			"left":      daysBetween(date, *a.MilkWithholdUntil),
		}))
	}
	lists := []gin.H{todayList("milk_withhold", "Молоко не сдавать — плановые сроки",
		"Нет записанных плановых ограничений; это не подтверждение допуска", []column{
			{key: "drug", title: "Препарат"},
			{key: "diagnosis", title: "Диагноз"},
			{key: "until", title: "Расчётная дата"},
			{key: "left", title: "Осталось, дн.", numeric: true},
		}, milk)}

	checks, calvings, repeats, scc := []gin.H{}, []gin.H{}, []gin.H{}, []gin.H{}
	reviewByAnimal := map[string][]string{}
	for _, s := range result.Signals {
		if !s.RequiresAttention {
			continue
		}
		if s.State == "review_required" {
			reviewByAnimal[s.AnimalID] = append(reviewByAnimal[s.AnimalID], s.Rule)
			continue
		}
		d := s.Details
		switch s.Rule {
		case "pregnancy_check":
			var note any
			if d["overdue"] == true {
				note = "просрочено"
			}
			checks = append(checks, row(s.AnimalID, gin.H{
				"inseminated": d["insemination_date"],
				"days":        d["days_since"],
				"overdue":     note,
			}))
		case "expected_calving":
			var note any
			if n, ok := d["days_remaining"].(float64); ok && n < 0 {
				note = "перехаживает"
			}
			calvings = append(calvings, row(s.AnimalID, gin.H{
				"expected": d["expected_date"],
				"left":     d["days_remaining"],
				"note":     note,
			}))
		case "repeat_breeders":
			repeats = append(repeats, row(s.AnimalID, gin.H{
				"attempts": d["confirmed_open_streak"],
				"dim":      animals[s.AnimalID].DIM,
			}))
		case "high_scc":
			var previous, last, day any
			if values, ok := d["scc_k"].([]any); ok && len(values) > 0 {
				last = values[len(values)-1]
				if len(values) > 1 {
					previous = values[len(values)-2]
				}
			}
			if dates, ok := d["dates"].([]any); ok && len(dates) > 0 {
				day = dates[len(dates)-1]
			}
			scc = append(scc, row(s.AnimalID, gin.H{
				"prev": previous,
				"last": last,
				"date": day,
				"note": ruleReason(s),
			}))
		}
	}

	canRepro := auth.Can(role, "repro:read")
	if canRepro {
		lists = append(lists, todayList("preg_check", "УЗИ к проведению",
			"Нет сигналов на проверку стельности", []column{
				{key: "inseminated", title: "Осеменение"},
				{key: "days", title: "Дней", numeric: true},
				{key: "overdue", title: ""},
			}, checks))
	}
	if canReadSignal(role, "expected_calving") {
		lists = append(lists, todayList("calvings", "Ожидаемые отёлы, 30 дней",
			"Нет сигналов ожидаемого отёла в этом окне", []column{
				{key: "expected", title: "Ожидаемая дата"},
				{key: "left", title: "Через, дн.", numeric: true},
				{key: "note", title: ""},
			}, calvings))
	}
	if canRepro {
		lists = append(lists, todayList("repeat_breeders", "3+ подтверждённых неудачных осеменения подряд",
			"Нет сигналов повторных неудачных осеменений", []column{
				{key: "attempts", title: "Неудач подряд", numeric: true},
				{key: "dim", title: "Дней доения", numeric: true},
			}, repeats))
	}
	if auth.Can(role, "vet:read") {
		lists = append(lists, todayList("high_scc", "Повышенные соматические клетки — проверить",
			"Нет текущих сигналов повышенного SCC", []column{
				{key: "prev", title: "Предыдущая", numeric: true},
				{key: "last", title: "Последняя", numeric: true},
				{key: "date", title: "Дата дойки"},
				{key: "note", title: "Основание"},
			}, scc))
	}

	reviewIDs := make([]string, 0, len(reviewByAnimal))
	for id := range reviewByAnimal {
		reviewIDs = append(reviewIDs, id)
	}
	sort.Strings(reviewIDs)
	reviews := []gin.H{}
	for _, id := range reviewIDs {
		labels := []string{}
		for _, rule := range reviewByAnimal[id] {
			labels = append(labels, ruleLabels[rule])
		}
		reviews = append(reviews, row(id, gin.H{"what": "Проверить историю: " + strings.Join(labels, ", ")}))
	}
	lists = append(lists, todayList("data_review", "Проверка исходных данных",
		"Нет сигналов противоречивой истории",
		[]column{{key: "what", title: "Что проверить"}}, reviews))

	if auth.Can(role, "vet:write") || role == auth.RoleManager {
		overdue := []gin.H{}
		for _, a := range snapshot.Animals {
			if texts := snapshot.Overdue[a.ID]; len(texts) > 0 {
				overdue = append(overdue, row(a.ID, gin.H{"what": strings.Join(texts, "; ")}))
			}
		}
		lists = append(lists, todayList("overdue_tests", "Просроченные исследования",
			"Нет отмеченных просроченных исследований",
			[]column{{key: "what", title: "Что просрочено"}}, overdue))
	}
	return lists
}
