package handler

import (
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// Thresholds of the "Today" work lists. They match the fixture config and are not
// yet configurable through the API.
const (
	pregCheckFromDays   = 30  // first day after insemination a pregnancy check is due
	pregCheckToDays     = 40  // after this the check is overdue
	calvingWindowBefore = 14  // overdue calvings stay on the list this many days
	calvingWindowAfter  = 30  // calvings expected within this many days are listed
	repeatBreederRun    = 3   // failed inseminations in a row
	sccThresholdK       = 200 // somatic cells, thousand per ml
	sccLookbackDays     = 45
)

type column struct {
	key, title string
	numeric    bool
}

func (col column) dto() gin.H {
	out := gin.H{"key": col.key, "title": col.title}
	if col.numeric {
		out["numeric"] = true
	}
	return out
}

// todayList is one block on the "Today" screen.
func todayList(key, title, empty string, columns []column, rows []gin.H) gin.H {
	cols := make([]gin.H, 0, len(columns))
	for _, col := range columns {
		cols = append(cols, col.dto())
	}
	return gin.H{"key": key, "title": title, "empty": empty, "total": len(rows), "columns": cols, "rows": rows}
}

// todayContext carries what every list builder needs.
type todayContext struct {
	h       *Handler
	date    time.Time
	role    string
	animals []model.Animal
}

func (t *todayContext) can(permission string) bool { return auth.Can(t.role, permission) }

func (t *todayContext) row(a model.Animal, cells gin.H) gin.H {
	return gin.H{
		"animal_id": a.ID,
		"inv":       t.h.inventoryNumber(a.ID, t.date),
		"name":      a.Name,
		"group":     t.h.groupName(t.h.stateFor(a.ID).GroupID),
		"cells":     cells,
	}
}

// today returns the work lists for the signed-in role.
func (h *Handler) today(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	t := &todayContext{h: h, date: h.businessDate(), role: u.Role}
	if h.db.Where("status = 'in_herd'").Find(&t.animals).Error != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось загрузить списки на сегодня")
		return
	}

	lists := []gin.H{t.milkWithholdList()}
	if t.can("repro:read") || t.can("calvings:write") {
		lists = append(lists, t.reproductionLists()...)
	}
	if u.Role != auth.RoleOperator {
		lists = append(lists, t.highSCCList())
	}
	if t.can("vet:write") || u.Role == auth.RoleManager {
		lists = append(lists, t.overdueTestsList())
	}
	lists = withDryOff(lists, h.dryOffList(u.Role, t.date))
	c.JSON(http.StatusOK, gin.H{"as_of": h.asOf(), "lists": lists})
}

// milkWithholdList: cows whose milk must not be sold today. Visible to every role.
func (t *todayContext) milkWithholdList() gin.H {
	rows := []gin.H{}
	for _, a := range t.animals {
		s := t.h.stateFor(a.ID)
		if s.MilkWithholdUntil == nil || s.MilkWithholdUntil.Before(t.date) {
			continue
		}
		rows = append(rows, t.row(a, gin.H{
			"drug":      s.MilkWithholdDrug,
			"diagnosis": s.MilkWithholdDiagnosis,
			"until":     formatDate(*s.MilkWithholdUntil),
			"left":      daysBetween(t.date, *s.MilkWithholdUntil),
		}))
	}
	return todayList("milk_withhold", "Молоко не сдавать",
		"Сегодня нет коров с ограничением по молоку",
		[]column{
			{key: "drug", title: "Препарат"},
			{key: "diagnosis", title: "Диагноз"},
			{key: "until", title: "Можно сдавать с"},
			{key: "left", title: "Осталось, дн.", numeric: true},
		}, rows)
}

// reproductionLists: pregnancy checks due, expected calvings and repeat breeders.
// Operators (calvings:write without repro:read) see only expected calving dates.
func (t *todayContext) reproductionLists() []gin.H {
	canRepro := t.can("repro:read")
	checks, calvings, repeats := []gin.H{}, []gin.H{}, []gin.H{}

	for _, a := range t.animals {
		var inseminations []model.Event
		t.h.db.Where("animal_id = ? AND type = 'insemination' AND deleted_at IS NULL AND event_date <= ?",
			a.ID, t.date).
			Order("event_date DESC, created_at DESC").
			Find(&inseminations)
		if len(inseminations) == 0 {
			continue
		}
		latest := inseminations[0]
		p := eventPayload(latest)
		result := stringValue(p["check_result"])
		daysSince := daysBetween(latest.EventDate, t.date)

		if canRepro && result == "" && daysSince >= pregCheckFromDays {
			bull := p["bull"]
			if id := stringValue(p["bull_id"]); id != "" {
				var b struct{ Name string }
				t.h.db.Table("bulls").Select("name").Where("id = ?", id).Scan(&b)
				if b.Name != "" {
					bull = b.Name
				}
			}
			var overdue any
			if daysSince > pregCheckToDays {
				overdue = "просрочено"
			}
			checks = append(checks, t.row(a, gin.H{
				"inseminated": formatDate(latest.EventDate),
				"days":        daysSince,
				"bull":        bull,
				"overdue":     overdue,
			}))
		}

		if result == "pregnant" {
			expected := latest.EventDate.AddDate(0, 0, gestationDays)
			left := daysBetween(t.date, expected)
			if left <= calvingWindowAfter && left >= -calvingWindowBefore {
				cells := gin.H{"expected": formatDate(expected), "left": left}
				if canRepro {
					var note any
					if left < 0 {
						note = "перехаживает"
					}
					cells["lactation"] = t.h.stateFor(a.ID).LactationNo + 1
					cells["note"] = note
				}
				calvings = append(calvings, t.row(a, cells))
			}
		}

		if canRepro {
			failed := 0
			for _, e := range inseminations {
				if stringValue(eventPayload(e)["check_result"]) != "open" {
					break
				}
				failed++
			}
			if failed >= repeatBreederRun {
				lastCheck := latest.EventDate
				if checkDate := parseDate(p["check_date"]); checkDate != nil {
					lastCheck = *checkDate
				}
				repeats = append(repeats, t.row(a, gin.H{
					"attempts": failed,
					"last":     formatDate(lastCheck),
					"dim":      t.h.stateFor(a.ID).DIM,
				}))
			}
		}
	}

	cell := func(row gin.H, key string) int { return row["cells"].(gin.H)[key].(int) }
	sort.Slice(checks, func(i, j int) bool { return cell(checks[i], "days") > cell(checks[j], "days") })
	sort.Slice(calvings, func(i, j int) bool { return cell(calvings[i], "left") < cell(calvings[j], "left") })

	const calvingsTitle = "Ожидаемые отёлы, 30 дней"
	const calvingsEmpty = "В ближайший месяц отёлов не ожидается"
	if !canRepro {
		return []gin.H{todayList("calvings", calvingsTitle, calvingsEmpty, []column{
			{key: "expected", title: "Ожидаемая дата"},
			{key: "left", title: "Через, дн.", numeric: true},
		}, calvings)}
	}
	return []gin.H{
		todayList("preg_check", "УЗИ к проведению", "Нет осеменённых коров, которым пора на УЗИ", []column{
			{key: "inseminated", title: "Осеменение"},
			{key: "days", title: "Дней", numeric: true},
			{key: "bull", title: "Бык"},
			{key: "overdue", title: ""},
		}, checks),
		todayList("calvings", calvingsTitle, calvingsEmpty, []column{
			{key: "expected", title: "Ожидаемая дата"},
			{key: "left", title: "Через, дн.", numeric: true},
			{key: "lactation", title: "Лактация", numeric: true},
			{key: "note", title: ""},
		}, calvings),
		todayList("repeat_breeders", "3+ неудачных осеменения подряд",
			"Нет коров с повторными неудачными осеменениями", []column{
				{key: "attempts", title: "Неудач подряд", numeric: true},
				{key: "last", title: "Последнее УЗИ"},
				{key: "dim", title: "Дней доения", numeric: true},
			}, repeats),
	}
}

// highSCCList: the last two reliable milk tests within the lookback both exceed the threshold.
func (t *todayContext) highSCCList() gin.H {
	type sample struct {
		date time.Time
		scc  float64
	}
	cutoff := t.date.AddDate(0, 0, -sccLookbackDays)
	rows := []gin.H{}
	for _, a := range t.animals {
		var tests []model.Event
		t.h.db.Where(`animal_id = ? AND type = 'milk_test' AND event_date >= ? AND event_date <= ?
				AND deleted_at IS NULL`, a.ID, cutoff, t.date).
			Order("event_date DESC, created_at DESC").
			Find(&tests)

		var last []sample
		for _, e := range tests {
			p := eventPayload(e)
			if p["suspect"] == true {
				continue
			}
			if scc, ok := number(p["scc_k"]); ok {
				last = append(last, sample{e.EventDate, scc})
				if len(last) == 2 {
					break
				}
			}
		}
		if len(last) == 2 && last[0].scc > sccThresholdK && last[1].scc > sccThresholdK {
			rows = append(rows, t.row(a, gin.H{
				"prev": last[1].scc,
				"last": last[0].scc,
				"date": formatDate(last[0].date),
			}))
		}
	}
	sort.Slice(rows, func(i, j int) bool {
		return rows[i]["cells"].(gin.H)["last"].(float64) > rows[j]["cells"].(gin.H)["last"].(float64)
	})
	return todayList("high_scc", "Сом. клетки выше 200 тыс./мл две дойки подряд",
		"Нет коров с ростом соматических клеток", []column{
			{key: "prev", title: "Предыдущая", numeric: true},
			{key: "last", title: "Последняя", numeric: true},
			{key: "date", title: "Дата дойки"},
		}, rows)
}

// overdueTestsList: overdue tests flagged in animal_gaps.
func (t *todayContext) overdueTestsList() gin.H {
	rows := []gin.H{}
	for _, a := range t.animals {
		var texts []string
		t.h.db.Table("animal_gaps").
			Where("animal_id = ? AND code = 'overdue_test'", a.ID).
			Pluck("detail", &texts)
		if len(texts) > 0 {
			rows = append(rows, t.row(a, gin.H{"what": strings.Join(texts, "; ")}))
		}
	}
	return todayList("overdue_tests", "Просроченные исследования", "Все исследования в срок",
		[]column{{key: "what", title: "Что просрочено"}}, rows)
}
