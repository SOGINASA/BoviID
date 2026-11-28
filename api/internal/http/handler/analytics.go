package handler

import (
	"math"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// Dry-off ("запуск") list: a pregnant lactating cow is moved to the dry group
// dryOffDays before the expected calving; the list shows cows due within dryOffLeadDays.
const (
	dryOffDays     = 60
	dryOffLeadDays = 10
	smallSampleN   = 30 // below this a conception rate is shown but not compared
)

// ---------------------------------------------------------------- reproduction analytics

// wilson returns the 95% Wilson score interval for k successes out of n.
func wilson(k, n int) (float64, float64) {
	if n == 0 {
		return 0, 0
	}
	const z = 1.96
	p := float64(k) / float64(n)
	nf := float64(n)
	d := 1 + z*z/nf
	c := (p + z*z/(2*nf)) / d
	h := z * math.Sqrt(p*(1-p)/nf+z*z/(4*nf*nf)) / d
	return math.Max(0, c-h), math.Min(1, c+h)
}

type reproRow struct {
	BullID    *string `gorm:"column:bull_id"`
	Tech      *string `gorm:"column:technician"`
	Detection *string `gorm:"column:heat_detection"`
	Sexed     *string `gorm:"column:sexed"`
	Result    string  `gorm:"column:result"`
	Attempt   int     `gorm:"column:attempt"`
}

// Inseminations with a checked result; the attempt number counts every insemination
// since the last calving before it (the first service after calving is attempt 1).
const reproRowsQuery = `
	WITH ins AS (
		SELECT e.id, e.animal_id, e.event_date, e.created_at, e.payload,
			(SELECT max(c.event_date) FROM animal_events c
				WHERE c.animal_id = e.animal_id AND c.type = 'calving' AND c.deleted_at IS NULL
					AND c.event_date <= e.event_date) AS calved
		FROM animal_events e
		JOIN animals an ON an.id = e.animal_id AND an.status = 'in_herd' -- archived animals stay out of analytics
		WHERE e.type = 'insemination' AND e.deleted_at IS NULL AND e.event_date <= ?
	), numbered AS (
		SELECT ins.*, row_number() OVER (
			PARTITION BY animal_id, calved ORDER BY event_date, created_at, id) AS attempt
		FROM ins
	)
	SELECT payload->>'bull_id' AS bull_id, payload->>'technician' AS technician,
		payload->>'heat_detection' AS heat_detection, payload->>'sexed' AS sexed,
		payload->>'check_result' AS result, attempt
	FROM numbered
	WHERE payload->>'check_result' IN ('pregnant', 'open') AND event_date >= ?`

// reproAnalytics: conception rate by bull, technician, heat detection, attempt and semen,
// each with a 95% interval so small samples are not over-read.
func (h *Handler) reproAnalytics(c *gin.Context) {
	period := "12m"
	if c.Query("period") == "all" {
		period = "all"
	}
	date := h.businessDate()
	from := time.Date(1900, 1, 1, 0, 0, 0, 0, time.UTC)
	if period == "12m" {
		from = date.AddDate(0, 0, -365)
	}
	var rows []reproRow
	if err := h.db.Raw(reproRowsQuery, date, from).Scan(&rows).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось посчитать аналитику осеменений")
		return
	}

	type bullInfo struct {
		ID, Code, Name string
		Breed, Country *string
	}
	var bulls []bullInfo
	h.db.Raw(`SELECT b.id, b.code, b.name, br.name AS breed, b.country
		FROM bulls b LEFT JOIN breeds br ON br.id = b.breed_id`).Scan(&bulls)
	bullByID := map[string]bullInfo{}
	for _, b := range bulls {
		bullByID[b.ID] = b
	}

	pregnant := 0
	for _, r := range rows {
		if r.Result == "pregnant" {
			pregnant++
		}
	}
	herdRate := 0.0
	if len(rows) > 0 {
		herdRate = float64(pregnant) / float64(len(rows))
	}

	group := func(key func(reproRow) string, label func(string) string, sub func(string) any) []gin.H {
		type acc struct{ n, k int }
		m := map[string]*acc{}
		for _, r := range rows {
			k := key(r)
			if k == "" {
				continue
			}
			if m[k] == nil {
				m[k] = &acc{}
			}
			m[k].n++
			if r.Result == "pregnant" {
				m[k].k++
			}
		}
		out := make([]gin.H, 0, len(m))
		for k, x := range m {
			lo, hi := wilson(x.k, x.n)
			var s any
			if sub != nil {
				s = sub(k)
			}
			out = append(out, gin.H{
				"key": k, "label": label(k), "sub": s, "n": x.n, "pregnant": x.k,
				"rate": float64(x.k) / float64(x.n), "ci_low": lo, "ci_high": hi, "small": x.n < smallSampleN,
			})
		}
		sort.SliceStable(out, func(i, j int) bool {
			ri, rj := out[i]["rate"].(float64), out[j]["rate"].(float64)
			if ri != rj {
				return ri > rj
			}
			return out[i]["key"].(string) < out[j]["key"].(string)
		})
		return out
	}
	str := func(p *string) string {
		if p == nil {
			return ""
		}
		return strings.TrimSpace(*p)
	}
	same := func(k string) string { return k }

	byAttempt := group(func(r reproRow) string {
		if r.Attempt >= 4 {
			return "4"
		}
		return strconv.Itoa(max(r.Attempt, 1))
	}, func(k string) string {
		if k == "4" {
			return "4-я и далее"
		}
		return k + "-я попытка"
	}, nil)
	sort.SliceStable(byAttempt, func(i, j int) bool {
		return byAttempt[i]["key"].(string) < byAttempt[j]["key"].(string)
	})

	c.JSON(http.StatusOK, gin.H{
		"as_of":     h.asOf(),
		"period":    period,
		"total":     len(rows),
		"pregnant":  pregnant,
		"herd_rate": herdRate,
		"by_bull": group(func(r reproRow) string { return str(r.BullID) }, func(k string) string {
			if b, ok := bullByID[k]; ok {
				return b.Name
			}
			return k
		}, func(k string) any {
			b, ok := bullByID[k]
			if !ok {
				return nil
			}
			parts := []string{b.Code}
			if b.Breed != nil && *b.Breed != "" {
				parts = append(parts, *b.Breed)
			}
			if b.Country != nil && *b.Country != "" {
				parts = append(parts, *b.Country)
			}
			return strings.Join(parts, " · ")
		}),
		"by_technician": group(func(r reproRow) string { return str(r.Tech) }, same, nil),
		"by_detection": group(func(r reproRow) string { return str(r.Detection) }, func(k string) string {
			if k == "synchronization" {
				return "Синхронизация"
			}
			return "Наблюдение (по охоте)"
		}, nil),
		"by_attempt": byAttempt,
		"by_sexed": group(func(r reproRow) string {
			if str(r.Sexed) == "true" {
				return "sexed"
			}
			return "conv"
		}, func(k string) string {
			if k == "sexed" {
				return "Сексированное семя"
			}
			return "Обычное семя"
		}, nil),
	})
}

// ---------------------------------------------------------------- camera scan

var verifyTokenRe = regexp.MustCompile(`/verify/([A-Za-z0-9_-]+)`)

// scanResolve maps a scanned code to an animal: the QR of a printed extract,
// an INZH in any spelling (KZT…, T…, last 9 digits) or an inventory number of an animal in the herd.
func (h *Handler) scanResolve(c *gin.Context) {
	code := strings.TrimSpace(c.Query("code"))
	if code == "" {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Пустой код")
		return
	}
	if runes := []rune(code); len(runes) > 200 {
		code = string(runes[:200])
	}
	if m := verifyTokenRe.FindStringSubmatch(code); m != nil {
		var link model.PublicLink
		if h.db.Where("token_hash = ? AND revoked_at IS NULL", auth.HashPublicToken(m[1])).First(&link).Error != nil {
			respond.Error(c, http.StatusNotFound, "not_found", "QR от отозванной или чужой выписки")
			return
		}
		c.JSON(http.StatusOK, gin.H{"animal_id": link.AnimalID, "matched": "qr"})
		return
	}

	compact := strings.ToUpper(strings.Join(strings.Fields(code), ""))
	inzh := compact
	if strings.HasPrefix(compact, "T") {
		inzh = "KZ" + compact
	}
	digits := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, compact)

	var ids []string
	q := h.db.Model(&model.Identifier{}).Distinct("animal_id").Where("kind = ?", identINZH)
	if len(digits) == 9 {
		q = q.Where("value = ? OR value = ?", inzh, "KZT"+digits)
	} else {
		q = q.Where("value = ?", inzh)
	}
	q.Pluck("animal_id", &ids)
	if len(ids) == 1 {
		c.JSON(http.StatusOK, gin.H{"animal_id": ids[0], "matched": "inzh"})
		return
	}

	if n, err := strconv.Atoi(compact); err == nil && n > 0 && len(compact) <= 6 {
		date := h.businessDate()
		ids = nil
		h.db.Raw(`SELECT DISTINCT i.animal_id FROM animal_identifiers i
			JOIN animals a ON a.id = i.animal_id
			WHERE i.kind = 'inventory' AND i.value = ? AND a.status = 'in_herd'
				AND i.valid_from <= ? AND (i.valid_to IS NULL OR i.valid_to >= ?)`,
			strconv.Itoa(n), date, date).Pluck("animal_id", &ids)
		if len(ids) == 1 {
			c.JSON(http.StatusOK, gin.H{"animal_id": ids[0], "matched": "inv"})
			return
		}
	}
	shown := code
	if runes := []rune(shown); len(runes) > 40 {
		shown = string(runes[:40])
	}
	respond.Error(c, http.StatusNotFound, "not_found", "Код «"+shown+"» не найден среди животных")
}

// ---------------------------------------------------------------- dry-off list

type dryOffCandidate struct {
	model.Animal
	InseminatedOn time.Time `gorm:"column:inseminated_on"`
	LastMilkKg    *float64  `gorm:"column:last_milk_kg"`
}

// Pregnant cows in a milking group whose latest insemination is confirmed and not yet followed by a calving.
const dryOffQuery = `
	SELECT a.*, i.event_date AS inseminated_on, s.last_milk_kg
	FROM animals a
	JOIN animal_state s ON s.animal_id = a.id
	JOIN groups g ON g.id = s.group_id AND g.kind = 'lactating'
	JOIN LATERAL (
		SELECT e.event_date, e.payload FROM animal_events e
		WHERE e.animal_id = a.id AND e.type = 'insemination' AND e.deleted_at IS NULL AND e.event_date <= ?
		ORDER BY e.event_date DESC, e.created_at DESC
		LIMIT 1
	) i ON true
	WHERE a.status = 'in_herd' AND i.payload->>'check_result' = 'pregnant'
		AND NOT EXISTS (
			SELECT 1 FROM animal_events c
			WHERE c.animal_id = a.id AND c.type = 'calving' AND c.deleted_at IS NULL AND c.event_date > i.event_date
		)`

// dryOffList: cows to move to the dry group within dryOffLeadDays (or already late).
// Shown to roles that plan reproduction or move animals; nil for the others.
func (h *Handler) dryOffList(role string, date time.Time) gin.H {
	if !auth.Can(role, "repro:read") && !auth.Can(role, "movements:write") {
		return nil
	}
	var cands []dryOffCandidate
	h.db.Raw(dryOffQuery, date).Scan(&cands)
	t := &todayContext{h: h, date: date, role: role}
	rows := []gin.H{}
	for _, a := range cands {
		expected := a.InseminatedOn.AddDate(0, 0, gestationDays)
		if !expected.After(date) {
			continue // calving date passed: it is on the calvings list as overdue
		}
		dryOn := expected.AddDate(0, 0, -dryOffDays)
		left := daysBetween(date, dryOn)
		if left > dryOffLeadDays {
			continue
		}
		var note, milk any
		if left < 0 {
			note = "просрочен на " + strconv.Itoa(-left) + " дн."
		} else if left == 0 {
			note = "сегодня"
		}
		if a.LastMilkKg != nil {
			milk = *a.LastMilkKg
		}
		rows = append(rows, t.row(a.Animal, gin.H{
			"dry_on":  formatDate(dryOn),
			"left":    left,
			"calving": formatDate(expected),
			"milk":    milk,
			"note":    note,
		}))
	}
	sort.SliceStable(rows, func(i, j int) bool {
		return rows[i]["cells"].(gin.H)["left"].(int) < rows[j]["cells"].(gin.H)["left"].(int)
	})
	return todayList("dry_off", "Запуск — перевод в сухостой",
		"Нет коров, которым пора в сухостой в ближайшие "+strconv.Itoa(dryOffLeadDays)+" дней",
		[]column{
			{key: "dry_on", title: "Дата запуска"},
			{key: "left", title: "Через, дн.", numeric: true},
			{key: "calving", title: "Ожидаемый отёл"},
			{key: "milk", title: "Посл. удой, кг", numeric: true},
			{key: "note", title: ""},
		}, rows)
}

// withDryOff places the dry-off list right after «Молоко не сдавать».
func withDryOff(lists []gin.H, dry gin.H) []gin.H {
	if dry == nil {
		return lists
	}
	at := 0
	if len(lists) > 0 && lists[0]["key"] == "milk_withhold" {
		at = 1
	}
	out := make([]gin.H, 0, len(lists)+1)
	out = append(out, lists[:at]...)
	out = append(out, dry)
	return append(out, lists[at:]...)
}
