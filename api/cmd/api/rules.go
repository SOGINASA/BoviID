package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var rulesClient *mlclient.Client

func configureRules() error {
	address := strings.TrimSpace(os.Getenv("ML_SERVICE_URL"))
	if address == "" {
		rulesClient = nil
		return nil
	}
	token := os.Getenv("ML_SERVICE_TOKEN")
	client, err := mlclient.New(address, token)
	if err != nil {
		return err
	}
	rulesClient = client
	return nil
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

// All inputs come from one read-only PostgreSQL snapshot. No customer records are
// sent by the browser and no result changes an event, treatment, or task status.
func readRulesSnapshot(ctx context.Context) (*rulesSnapshot, error) {
	result := &rulesSnapshot{Input: mlclient.Snapshot{ContractVersion: mlclient.ContractVersion, AsOf: asOfDate, Animals: []mlclient.Animal{}, Events: []mlclient.Event{}}, Overdue: map[string][]string{}}
	err := database.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		query := `SELECT a.id,a.name,i.value AS inventory,g.name AS group_name,s.dim,s.milk_withhold_until,s.milk_withhold_drug,s.milk_withhold_diagnosis
		 FROM animals a LEFT JOIN animal_state s ON s.animal_id=a.id LEFT JOIN groups g ON g.id=s.group_id
		 LEFT JOIN LATERAL (SELECT value FROM animal_identifiers WHERE animal_id=a.id AND kind='inventory' AND valid_from<=? AND (valid_to IS NULL OR valid_to>=?) ORDER BY valid_from DESC LIMIT 1) i ON true
		 WHERE a.status='in_herd' AND (a.birth_date IS NULL OR a.birth_date<=?) AND (a.arrival_date IS NULL OR a.arrival_date<=?) ORDER BY a.id LIMIT 10001`
		if err := tx.Raw(query, asOfDate, asOfDate, asOfDate, asOfDate).Scan(&result.Animals).Error; err != nil {
			return err
		}
		if len(result.Animals) > 10000 {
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
		var events []Event
		if err := tx.Select("id,animal_id,type,event_date,payload,match_confidence").Where("animal_id IN ? AND type IN ? AND event_date<=? AND deleted_at IS NULL", ids, []string{"milk_test", "insemination", "pregnancy_check", "calving"}, asOfDate).Order("animal_id,event_date,id").Limit(100001).Find(&events).Error; err != nil {
			return err
		}
		if len(events) > 100000 {
			return errors.New("rules event limit exceeded")
		}
		for _, e := range events {
			result.Input.Events = append(result.Input.Events, mlclient.Event{ID: e.ID, AnimalID: e.AnimalID, Type: e.Type, EventDate: e.EventDate.Format("2006-01-02"), Payload: json.RawMessage(e.Payload), ReviewRequired: e.MatchConfidence == "inferred"})
		}
		var issues []struct {
			ID       string
			AnimalID string
		}
		if err := tx.Table("import_issues").Select("id,animal_id").Where("animal_id IN ? AND status='open'", ids).Order("id").Limit(100001).Scan(&issues).Error; err != nil {
			return err
		}
		if len(issues) > 100000 {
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
		if err := tx.Table("animal_gaps").Select("animal_id,detail").Where("animal_id IN ? AND code='overdue_test'", ids).Order("animal_id,detail").Scan(&gaps).Error; err != nil {
			return err
		}
		for _, gap := range gaps {
			result.Overdue[gap.AnimalID] = append(result.Overdue[gap.AnimalID], gap.Detail)
		}
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return result, err
}

func hasPermission(u User, permission string) bool {
	for _, p := range permissions[u.Role] {
		if p == permission {
			return true
		}
	}
	return false
}
func canReadSignal(u User, rule string) bool {
	if rule == "high_scc" {
		return hasPermission(u, "vet:read")
	}
	if rule == "expected_calving" {
		return hasPermission(u, "repro:read") || hasPermission(u, "calvings:write")
	}
	return hasPermission(u, "repro:read")
}

func filterRulesResult(result *mlclient.Result, u User) {
	signals := []mlclient.Signal{}
	allowedAnimals := map[string]bool{}
	allowedEvidence := map[string]bool{}
	for _, s := range result.Signals {
		if canReadSignal(u, s.Rule) {
			signals = append(signals, s)
			allowedAnimals[s.AnimalID] = true
			for _, id := range s.EvidenceIDs {
				allowedEvidence[id] = true
			}
		}
	}
	result.Signals = signals
	tasks := []map[string]any{}
	for _, task := range result.TaskProposals {
		rules, ok := task["source_rules"].([]any)
		allowed := ok && len(rules) > 0
		for _, raw := range rules {
			rule, ok := raw.(string)
			if !ok || !canReadSignal(u, rule) {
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

func calculateRules(c *gin.Context) (*rulesSnapshot, *mlclient.Result, bool) {
	if rulesClient == nil {
		fail(c, 503, "rules_unavailable", "Сервис расчёта сигналов не подключён")
		return nil, nil, false
	}
	snapshot, err := readRulesSnapshot(c.Request.Context())
	if err != nil {
		logger.Error("rules snapshot failed", "request_id", c.GetString("request_id"), "error", err)
		fail(c, 503, "rules_unavailable", "Не удалось подготовить данные для расчёта сигналов")
		return nil, nil, false
	}
	result, err := rulesClient.Evaluate(c.Request.Context(), snapshot.Input)
	if err != nil {
		logger.Error("rules evaluation failed", "request_id", c.GetString("request_id"), "error", err)
		fail(c, 503, "rules_unavailable", "Расчёт сигналов временно недоступен. Повторите запрос")
		return nil, nil, false
	}
	u, ok := current(c)
	if !ok {
		return nil, nil, false
	}
	filterRulesResult(result, u)
	return snapshot, result, true
}

func signalProposals(c *gin.Context) {
	_, result, ok := calculateRules(c)
	if ok {
		c.Header("Cache-Control", "no-store")
		c.JSON(200, result)
	}
}

func integratedToday(c *gin.Context) {
	if rulesClient == nil {
		c.Header("X-Rules-Engine", "legacy-go")
		today(c)
		return
	}
	snapshot, result, ok := calculateRules(c)
	if !ok {
		return
	}
	u, _ := current(c)
	c.Header("X-Rules-Engine", "python")
	c.Header("Cache-Control", "no-store")
	c.JSON(200, gin.H{"as_of": asOfDate, "lists": rulesTodayLists(snapshot, result, u), "rules_source": "python", "signals_version": result.SignalsVersion, "policy_source": result.PolicySource, "tasks_persisted": false, "milk_source": "legacy_planned_dates_not_clinical_clearance"})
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

func rulesTodayLists(snapshot *rulesSnapshot, result *mlclient.Result, u User) []gin.H {
	animals := map[string]ruleAnimal{}
	for _, a := range snapshot.Animals {
		animals[a.ID] = a
	}
	row := func(id string, cells gin.H) gin.H {
		a := animals[id]
		var inv any
		if n, e := strconv.Atoi(a.Inventory); e == nil {
			inv = n
		}
		return gin.H{"animal_id": id, "inv": inv, "name": a.Name, "group": a.GroupName, "cells": cells}
	}
	lists := []gin.H{}
	add := func(key, title, empty string, columns []gin.H, rows []gin.H) {
		lists = append(lists, gin.H{"key": key, "title": title, "empty": empty, "columns": columns, "rows": rows, "total": len(rows)})
	}
	milk := []gin.H{}
	for _, a := range snapshot.Animals {
		if a.MilkWithholdUntil != nil && !a.MilkWithholdUntil.Before(businessDate()) {
			milk = append(milk, row(a.ID, gin.H{"drug": a.MilkWithholdDrug, "diagnosis": a.MilkWithholdDiagnosis, "until": a.MilkWithholdUntil.Format("2006-01-02"), "left": int(a.MilkWithholdUntil.Sub(businessDate()).Hours() / 24)}))
		}
	}
	add("milk_withhold", "Молоко не сдавать — плановые сроки", "Нет записанных плановых ограничений; это не подтверждение допуска", []gin.H{{"key": "drug", "title": "Препарат"}, {"key": "diagnosis", "title": "Диагноз"}, {"key": "until", "title": "Расчётная дата"}, {"key": "left", "title": "Осталось, дн.", "numeric": true}}, milk)
	checks, calvings, repeats, scc, reviews := []gin.H{}, []gin.H{}, []gin.H{}, []gin.H{}, []gin.H{}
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
			checks = append(checks, row(s.AnimalID, gin.H{"inseminated": d["insemination_date"], "days": d["days_since"], "overdue": note}))
		case "expected_calving":
			var note any
			if n, ok := d["days_remaining"].(float64); ok && n < 0 {
				note = "перехаживает"
			}
			calvings = append(calvings, row(s.AnimalID, gin.H{"expected": d["expected_date"], "left": d["days_remaining"], "note": note}))
		case "repeat_breeders":
			repeats = append(repeats, row(s.AnimalID, gin.H{"attempts": d["confirmed_open_streak"], "dim": animals[s.AnimalID].DIM}))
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
			scc = append(scc, row(s.AnimalID, gin.H{"prev": previous, "last": last, "date": day, "note": ruleReason(s)}))
		}
	}
	if hasPermission(u, "repro:read") {
		add("preg_check", "УЗИ к проведению", "Нет сигналов на проверку стельности", []gin.H{{"key": "inseminated", "title": "Осеменение"}, {"key": "days", "title": "Дней", "numeric": true}, {"key": "overdue", "title": ""}}, checks)
	}
	if canReadSignal(u, "expected_calving") {
		add("calvings", "Ожидаемые отёлы, 30 дней", "Нет сигналов ожидаемого отёла в этом окне", []gin.H{{"key": "expected", "title": "Ожидаемая дата"}, {"key": "left", "title": "Через, дн.", "numeric": true}, {"key": "note", "title": ""}}, calvings)
	}
	if hasPermission(u, "repro:read") {
		add("repeat_breeders", "3+ подтверждённых неудачных осеменения подряд", "Нет сигналов повторных неудачных осеменений", []gin.H{{"key": "attempts", "title": "Неудач подряд", "numeric": true}, {"key": "dim", "title": "Дней доения", "numeric": true}}, repeats)
	}
	if hasPermission(u, "vet:read") {
		add("high_scc", "Повышенные соматические клетки — проверить", "Нет текущих сигналов повышенного SCC", []gin.H{{"key": "prev", "title": "Предыдущая", "numeric": true}, {"key": "last", "title": "Последняя", "numeric": true}, {"key": "date", "title": "Дата дойки"}, {"key": "note", "title": "Основание"}}, scc)
	}
	ids := []string{}
	for id := range reviewByAnimal {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		labels := []string{}
		for _, rule := range reviewByAnimal[id] {
			labels = append(labels, map[string]string{"high_scc": "SCC", "pregnancy_check": "УЗИ", "repeat_breeders": "осеменения", "expected_calving": "отёл"}[rule])
		}
		reviews = append(reviews, row(id, gin.H{"what": "Проверить историю: " + strings.Join(labels, ", ")}))
	}
	add("data_review", "Проверка исходных данных", "Нет сигналов противоречивой истории", []gin.H{{"key": "what", "title": "Что проверить"}}, reviews)
	if hasPermission(u, "vet:write") || u.Role == "manager" {
		overdue := []gin.H{}
		for _, a := range snapshot.Animals {
			if len(snapshot.Overdue[a.ID]) > 0 {
				overdue = append(overdue, row(a.ID, gin.H{"what": strings.Join(snapshot.Overdue[a.ID], "; ")}))
			}
		}
		add("overdue_tests", "Просроченные исследования", "Нет отмеченных просроченных исследований", []gin.H{{"key": "what", "title": "Что просрочено"}}, overdue)
	}
	return lists
}
