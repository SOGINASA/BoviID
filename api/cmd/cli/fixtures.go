package main

// load-fixtures loads web/mock/.data/db.json (built by web/mock/build_fixtures.py from
// the customer's Excel) into PostgreSQL, so the deployed API serves the same herd
// as the mock. Every value comes from the workbook; nothing is invented here.

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

var inzhRE = regexp.MustCompile(`^KZT[0-9]{9}$`)

// idNamespace makes fixture ids ("a00001", "ins-2") into stable UUIDs,
// so reloading the same workbook keeps animal links the same.
var idNamespace = uuid.MustParse("6d0f3f4e-5c43-4a7e-9a52-1b0f5d2c7e11")

type fxAnimal struct {
	ID            string  `json:"id"`
	Inv           *int    `json:"inv"`
	INZH          *string `json:"inzh"`
	Name          *string `json:"name"`
	Sex           string  `json:"sex"`
	Breed         *string `json:"breed"`
	BirthDate     *string `json:"birth_date"`
	Origin        string  `json:"origin"`
	OriginCountry *string `json:"origin_country"`
	ForeignID     *string `json:"foreign_id"`
	ArrivalDate   *string `json:"arrival_date"`
	DamID         *string `json:"dam_id"`
	SireBullID    *string `json:"sire_bull_id"`
	Status        string  `json:"status"`
	CreatedFrom   string  `json:"created_from"`
	DisposalDate  *string `json:"disposal_date"`
}

type fxState struct {
	Group       *string `json:"group"`
	LactationNo int     `json:"lactation_no"`
	DIM         *int    `json:"dim"`
	Phys        string  `json:"phys"`
	OnTreatment bool    `json:"on_treatment"`
	Repro       *struct {
		Days *int `json:"days"`
	} `json:"repro"`
	MilkWithhold *struct {
		Until       string  `json:"until"`
		Drug        *string `json:"drug"`
		Diagnosis   *string `json:"diagnosis"`
		TreatmentID string  `json:"treatment_id"`
	} `json:"milk_withhold"`
	LastMilk *struct {
		KG *float64 `json:"kg"`
	} `json:"last_milk"`
}

type fxIssue struct {
	ID         string           `json:"id"`
	Sheet      string           `json:"sheet"`
	Row        int              `json:"row"`
	Code       string           `json:"code"`
	Severity   string           `json:"severity"`
	Message    string           `json:"message"`
	Raw        json.RawMessage  `json:"raw"`
	Candidates []map[string]any `json:"candidates"`
	AnimalID   *string          `json:"animal_id"`
}

type fixture struct {
	Meta struct {
		AsOf       string `json:"as_of_date"`
		FileName   string `json:"file_name"`
		FileSHA256 string `json:"file_sha256"`
	} `json:"meta"`
	Bulls []struct {
		Code     string  `json:"code"`
		Name     string  `json:"name"`
		Breed    string  `json:"breed"`
		Supplier *string `json:"supplier"`
		Country  *string `json:"country"`
	} `json:"bulls"`
	Animals []fxAnimal                               `json:"animals"`
	States  map[string]fxState                       `json:"states"`
	Gaps    map[string][]struct{ Code, Text string } `json:"gaps"`
	Events  map[string][]map[string]any              `json:"events"`
	Import  struct {
		Sheets []map[string]any `json:"sheets"`
	} `json:"import"`
	Issues []fxIssue `json:"issues"`
}

// Rows written by the loader. Import events have no author, so CreatedBy is nullable here.
type animalRow struct {
	ID            string
	Sex           string
	BirthDate     *time.Time
	BreedID       *string
	Name          *string
	Origin        string
	OriginCountry *string
	ForeignID     *string
	ArrivalDate   *time.Time
	DamID         *string
	SireBullID    *string
	Status        string
	CreatedFrom   string
}

func (animalRow) TableName() string { return "animals" }

type identifierRow struct {
	ID        string
	AnimalID  string
	Kind      string
	Value     string
	ValidFrom time.Time
	ValidTo   *time.Time
}

func (identifierRow) TableName() string { return "animal_identifiers" }

type stateRow struct {
	AnimalID                string
	GroupID                 *string
	Phys                    string
	LactationNo             int
	DIM                     *int
	ReproDays               *int
	LastMilkKG              *float64
	TreatmentUntil          *time.Time
	MilkWithholdUntil       *time.Time
	MilkWithholdDrug        *string
	MilkWithholdDiagnosis   *string
	MilkWithholdTreatmentID *string
	OnTreatment             bool
}

func (stateRow) TableName() string { return "animal_state" }

type gapRow struct {
	AnimalID string
	Code     string
	Detail   string
}

func (gapRow) TableName() string { return "animal_gaps" }

type eventRow struct {
	ID              string
	AnimalID        string
	Type            string
	EventDate       time.Time
	Source          string
	ImportBatchID   string
	SourceSheet     string
	SourceRow       int
	Raw             datatypes.JSON
	Payload         datatypes.JSON
	MatchConfidence string
}

func (eventRow) TableName() string { return "animal_events" }

type issueRow struct {
	ID         string
	BatchID    string
	Sheet      string
	Row        int
	Code       string
	Severity   string
	Message    string
	Raw        datatypes.JSON
	Candidates datatypes.JSON
	AnimalID   *string
	Status     string
}

func (issueRow) TableName() string { return "import_issues" }

// importedTables are emptied by --replace. Users and groups are kept.
var importedTables = []string{
	"predictions", "public_links", "audit_log", "import_issues", "animal_events",
	"animal_gaps", "animal_state", "animal_identifiers", "animals", "import_batches",
	"bull_aliases", "bulls", "breed_aliases", "breeds",
	"drugs", "diagnosis_aliases", "diagnoses", "procedure_types", "staff",
}

func loadFixtures(db *gorm.DB, path string, replace bool) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var fx fixture
	if err := json.Unmarshal(data, &fx); err != nil {
		return fmt.Errorf("parse %s: %w", path, err)
	}
	if fx.Meta.FileSHA256 == "" || len(fx.Animals) == 0 {
		return errors.New("файл не похож на db.json из build_fixtures.py")
	}

	return db.Transaction(func(tx *gorm.DB) error {
		var existing int64
		tx.Table("animals").Count(&existing)
		if existing > 0 && !replace {
			return fmt.Errorf("в базе уже %d животных; запустите с --replace, чтобы заменить данные", existing)
		}
		if replace {
			if err := tx.Exec("TRUNCATE " + strings.Join(importedTables, ", ") + " CASCADE").Error; err != nil {
				return err
			}
		}
		l := &loader{tx: tx, fx: &fx, sha: fx.Meta.FileSHA256, ids: map[string]string{}}
		return l.run()
	})
}

type loader struct {
	tx       *gorm.DB
	fx       *fixture
	sha      string
	batchID  string
	ids      map[string]string // fixture animal id -> uuid
	bulls    map[string]string // bull code -> uuid
	bullName map[string]string
	groups   map[string]string // group name -> uuid
	breedIDs map[string]string // breed name -> uuid
	skipped  map[string]int
}

func (l *loader) uid(fixtureID string) string {
	return uuid.NewSHA1(idNamespace, []byte(l.sha+":"+fixtureID)).String()
}

func (l *loader) run() error {
	l.skipped = map[string]int{}
	steps := []struct {
		name string
		fn   func() error
	}{
		{"batch", l.loadBatch},
		{"dictionaries", l.loadDictionaries},
		{"animals", l.loadAnimals},
		{"identifiers", l.loadIdentifiers},
		{"events", l.loadEvents},
		{"state", l.loadState},
		{"gaps", l.loadGaps},
		{"issues", l.loadIssues},
	}
	for _, s := range steps {
		start := time.Now()
		if err := s.fn(); err != nil {
			return fmt.Errorf("%s: %w", s.name, err)
		}
		fmt.Printf("  %-12s %s\n", s.name, time.Since(start).Round(time.Millisecond))
	}
	if len(l.skipped) > 0 {
		keys := make([]string, 0, len(l.skipped))
		for k := range l.skipped {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			fmt.Printf("  пропущено %s: %d\n", k, l.skipped[k])
		}
	}
	return nil
}

func (l *loader) loadBatch() error {
	totals := map[string]int64{}
	for _, s := range l.fx.Import.Sheets {
		for _, k := range []string{"rows", "accepted", "fixed", "review", "rejected"} {
			if v, ok := s[k].(float64); ok {
				totals[k] += int64(v)
			}
		}
	}
	stats, _ := json.Marshal(map[string]any{"totals": totals, "sheets": l.fx.Import.Sheets})
	l.batchID = l.uid("batch")
	now := time.Now()
	return l.tx.Exec(`INSERT INTO import_batches(id, file_name, file_sha256, status, started_at, finished_at, stats)
		VALUES (?, ?, ?, 'done', ?, ?, ?)`,
		l.batchID, l.fx.Meta.FileName, l.sha, now, now, datatypes.JSON(stats)).Error
}

func (l *loader) loadDictionaries() error {
	tx := l.tx

	// Breeds from animals and bulls.
	breeds := map[string]string{}
	addBreed := func(name string) {
		if name = strings.TrimSpace(name); name != "" && breeds[name] == "" {
			breeds[name] = l.uid("breed:" + name)
		}
	}
	for _, a := range l.fx.Animals {
		if a.Breed != nil {
			addBreed(*a.Breed)
		}
	}
	for _, b := range l.fx.Bulls {
		addBreed(b.Breed)
	}
	for name, id := range breeds {
		if err := tx.Exec("INSERT INTO breeds(id, name) VALUES (?, ?)", id, name).Error; err != nil {
			return err
		}
	}

	l.bulls, l.bullName = map[string]string{}, map[string]string{}
	for _, b := range l.fx.Bulls {
		id := l.uid("bull:" + b.Code)
		l.bulls[b.Code], l.bullName[b.Code] = id, b.Name
		var breedID *string
		if v, ok := breeds[strings.TrimSpace(b.Breed)]; ok {
			breedID = &v
		}
		if err := tx.Exec(`INSERT INTO bulls(id, code, name, breed_id, supplier, country) VALUES (?, ?, ?, ?, ?, ?)`,
			id, b.Code, b.Name, breedID, b.Supplier, b.Country).Error; err != nil {
			return err
		}
	}

	var groups []struct{ ID, Name string }
	tx.Table("groups").Select("id, name").Scan(&groups)
	l.groups = map[string]string{}
	for _, g := range groups {
		l.groups[g.Name] = g.ID
	}

	// Form dictionaries: the first treatment of each drug gives its defaults, as in the mock.
	drugs := map[string]bool{}
	diagnoses := map[string]bool{}
	for _, t := range l.fx.Events["treatment"] {
		drug := str(t["drug"])
		if drug != "" && !drugs[drug] {
			drugs[drug] = true
			if err := tx.Exec(`INSERT INTO drugs(name, default_course_days, default_milk_withdrawal_days, default_route, default_dose)
				VALUES (?, ?, ?, ?, ?)`, drug, num(t["course_days"]), num(t["milk_withdrawal_days"]),
				nullStr(t["route"]), nullStr(t["dose"])).Error; err != nil {
				return err
			}
		}
		if d := str(t["diagnosis"]); d != "" && !diagnoses[d] {
			diagnoses[d] = true
			category := str(t["category"])
			if category == "" {
				category = "other"
			}
			if err := tx.Exec("INSERT INTO diagnoses(name, category) VALUES (?, ?)", d, category).Error; err != nil {
				return err
			}
		}
		if v := str(t["vet"]); v != "" {
			if err := tx.Exec("INSERT INTO staff(name, role) VALUES (?, 'vet') ON CONFLICT DO NOTHING", v).Error; err != nil {
				return err
			}
		}
	}
	procedures := map[string]bool{}
	for _, p := range l.fx.Events["vet_procedure"] {
		name := str(p["procedure"])
		kind := str(p["kind"])
		if name == "" || procedures[name] || (kind != "test" && kind != "vaccination") {
			continue
		}
		procedures[name] = true
		if err := tx.Exec("INSERT INTO procedure_types(name, kind, default_product) VALUES (?, ?, ?)",
			name, kind, nullStr(p["product"])).Error; err != nil {
			return err
		}
	}
	for _, e := range l.fx.Events["insemination"] {
		if v := str(e["technician"]); v != "" {
			if err := tx.Exec("INSERT INTO staff(name, role) VALUES (?, 'technician') ON CONFLICT DO NOTHING", v).Error; err != nil {
				return err
			}
		}
	}

	l.breedIDs = breeds
	return nil
}

func (l *loader) loadAnimals() error {
	rows := make([]animalRow, 0, len(l.fx.Animals))
	for _, a := range l.fx.Animals {
		l.ids[a.ID] = l.uid(a.ID)
	}
	for _, a := range l.fx.Animals {
		r := animalRow{
			ID:            l.ids[a.ID],
			Sex:           a.Sex,
			BirthDate:     date(a.BirthDate),
			Name:          a.Name,
			Origin:        a.Origin,
			OriginCountry: a.OriginCountry,
			ForeignID:     a.ForeignID,
			ArrivalDate:   date(a.ArrivalDate),
			Status:        a.Status,
			CreatedFrom:   a.CreatedFrom,
		}
		if a.Breed != nil {
			if id, ok := l.breedIDs[strings.TrimSpace(*a.Breed)]; ok {
				r.BreedID = &id
			}
		}
		if a.SireBullID != nil {
			if id, ok := l.bulls[*a.SireBullID]; ok {
				r.SireBullID = &id
			}
		}
		rows = append(rows, r)
	}
	if err := l.tx.Omit("DamID").CreateInBatches(rows, 500).Error; err != nil {
		return err
	}
	// Dams reference other animals, so they are set once every animal exists.
	for _, a := range l.fx.Animals {
		if a.DamID == nil {
			continue
		}
		dam, ok := l.ids[*a.DamID]
		if !ok || dam == l.ids[a.ID] {
			l.skipped["мать не найдена"]++
			continue
		}
		if err := l.tx.Exec("UPDATE animals SET dam_id = ? WHERE id = ?", dam, l.ids[a.ID]).Error; err != nil {
			return err
		}
	}
	return nil
}

type span struct{ from, to time.Time }

// loadIdentifiers stores inventory numbers and INZH for the time the animal was on the farm.
// The table forbids two animals holding the same value at the same time; such conflicts
// stay in the review queue and are reported instead of failing the load.
func (l *loader) loadIdentifiers() error {
	far := time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC)
	taken := map[string][]span{}
	var rows []identifierRow
	add := func(animalID, kind, value string, from time.Time, to *time.Time) {
		key := kind + ":" + value
		end := far
		if to != nil {
			end = *to
		}
		for _, s := range taken[key] {
			if !from.After(s.to) && !s.from.After(end) {
				l.skipped["номер занят другим животным в тот же период ("+kind+")"]++
				return
			}
		}
		taken[key] = append(taken[key], span{from, end})
		rows = append(rows, identifierRow{ID: uuid.NewString(), AnimalID: animalID, Kind: kind, Value: value, ValidFrom: from, ValidTo: to})
	}

	// Registry animals first: on a conflict the registry row keeps the number.
	animals := append([]fxAnimal(nil), l.fx.Animals...)
	sort.SliceStable(animals, func(i, j int) bool {
		return animals[i].CreatedFrom == "registry" && animals[j].CreatedFrom != "registry"
	})
	for _, a := range animals {
		from := time.Date(1900, 1, 1, 0, 0, 0, 0, time.UTC)
		if d := date(a.BirthDate); d != nil {
			from = *d
		} else if d := date(a.ArrivalDate); d != nil {
			from = *d
		}
		if d := date(a.ArrivalDate); d != nil && a.Origin != "own" && d.Before(from) {
			from = *d
		}
		to := date(a.DisposalDate)
		if to != nil && to.Before(from) {
			to = &from
		}
		id := l.ids[a.ID]
		if a.Inv != nil {
			add(id, "inventory", fmt.Sprint(*a.Inv), from, to)
		}
		if a.INZH != nil && inzhRE.MatchString(*a.INZH) {
			add(id, "inzh", *a.INZH, from, to)
		}
	}
	return l.tx.CreateInBatches(rows, 1000).Error
}

// envelope keys of fixture events that are not part of the payload.
var envelope = map[string]bool{"id": true, "type": true, "animal_id": true, "date": true, "source": true, "raw": true, "match": true}

func (l *loader) loadEvents() error {
	types := []string{"insemination", "calving", "milk_test", "treatment", "vet_procedure", "movement", "disposal"}
	var rows []eventRow
	for _, typ := range types {
		for _, e := range l.fx.Events[typ] {
			animal, ok := l.ids[str(e["animal_id"])]
			d := date(strPtr(e["date"]))
			if !ok || d == nil {
				l.skipped["события без животного или даты"]++
				continue
			}
			p := map[string]any{}
			for k, v := range e {
				if !envelope[k] {
					p[k] = v
				}
			}
			switch typ {
			case "insemination":
				code := str(e["bull_id"])
				if id, ok := l.bulls[code]; ok {
					p["bull_id"], p["bull"], p["bull_code"] = id, l.bullName[code], code
				} else {
					p["bull_id"], p["bull"] = nil, e["bull_raw"]
				}
			case "calving":
				if calves, ok := p["calves"].([]any); ok {
					for _, c := range calves {
						if cm, ok := c.(map[string]any); ok {
							if id, ok := l.ids[str(cm["animal_id"])]; ok {
								cm["animal_id"] = id
							} else {
								cm["animal_id"] = nil
							}
						}
					}
				}
			case "treatment":
				p["treatment_until"] = d.AddDate(0, 0, num(e["course_days"])).Format(time.DateOnly)
			}
			payload, _ := json.Marshal(p)
			source, _ := e["source"].(map[string]any)
			match := str(e["match"])
			if match != "exact" && match != "normalized" && match != "inferred" {
				match = "exact"
			}
			rows = append(rows, eventRow{
				ID:              l.uid(str(e["id"])),
				AnimalID:        animal,
				Type:            typ,
				EventDate:       *d,
				Source:          "import",
				ImportBatchID:   l.batchID,
				SourceSheet:     str(source["sheet"]),
				SourceRow:       num(source["row"]),
				Raw:             datatypes.JSON("{}"),
				Payload:         datatypes.JSON(payload),
				MatchConfidence: match,
			})
		}
	}
	return l.tx.CreateInBatches(rows, 1000).Error
}

func (l *loader) loadState() error {
	treatmentUntil := map[string]time.Time{}
	for _, t := range l.fx.Events["treatment"] {
		d := date(strPtr(t["date"]))
		if d == nil {
			continue
		}
		end := d.AddDate(0, 0, num(t["course_days"]))
		if id := str(t["animal_id"]); end.After(treatmentUntil[id]) {
			treatmentUntil[id] = end
		}
	}
	var rows []stateRow
	for fid, s := range l.fx.States {
		id, ok := l.ids[fid]
		if !ok {
			continue
		}
		r := stateRow{AnimalID: id, Phys: s.Phys, LactationNo: s.LactationNo, DIM: s.DIM, OnTreatment: s.OnTreatment}
		if r.Phys == "" {
			r.Phys = "young"
		}
		if s.Group != nil {
			if g, ok := l.groups[*s.Group]; ok {
				r.GroupID = &g
			}
		}
		if s.Repro != nil {
			r.ReproDays = s.Repro.Days
		}
		if s.LastMilk != nil {
			r.LastMilkKG = s.LastMilk.KG
		}
		if t, ok := treatmentUntil[fid]; ok {
			r.TreatmentUntil = &t
		}
		if m := s.MilkWithhold; m != nil {
			r.MilkWithholdUntil = date(&m.Until)
			r.MilkWithholdDrug, r.MilkWithholdDiagnosis = m.Drug, m.Diagnosis
			tid := l.uid(m.TreatmentID)
			r.MilkWithholdTreatmentID = &tid
		}
		rows = append(rows, r)
	}
	return l.tx.CreateInBatches(rows, 500).Error
}

func (l *loader) loadGaps() error {
	seen := map[gapRow]bool{}
	var rows []gapRow
	for fid, gaps := range l.fx.Gaps {
		id, ok := l.ids[fid]
		if !ok {
			continue
		}
		for _, g := range gaps {
			r := gapRow{AnimalID: id, Code: g.Code, Detail: g.Text}
			if !seen[r] {
				seen[r] = true
				rows = append(rows, r)
			}
		}
	}
	if len(rows) == 0 {
		return nil
	}
	return l.tx.CreateInBatches(rows, 1000).Error
}

func (l *loader) loadIssues() error {
	rows := make([]issueRow, 0, len(l.fx.Issues))
	for _, i := range l.fx.Issues {
		for _, c := range i.Candidates {
			if id, ok := l.ids[str(c["animal_id"])]; ok {
				c["animal_id"] = id
			}
		}
		candidates, _ := json.Marshal(i.Candidates)
		if i.Candidates == nil {
			candidates = []byte("[]")
		}
		raw := datatypes.JSON(i.Raw)
		if len(raw) == 0 || string(raw) == "null" {
			raw = datatypes.JSON("{}")
		}
		r := issueRow{
			ID: l.uid(i.ID), BatchID: l.batchID, Sheet: i.Sheet, Row: i.Row, Code: i.Code,
			Severity: i.Severity, Message: i.Message, Raw: raw, Candidates: datatypes.JSON(candidates), Status: "open",
		}
		if i.AnimalID != nil {
			if id, ok := l.ids[*i.AnimalID]; ok {
				r.AnimalID = &id
			}
		}
		rows = append(rows, r)
	}
	if len(rows) == 0 {
		return nil
	}
	return l.tx.CreateInBatches(rows, 500).Error
}

// --- small JSON helpers

func str(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case float64:
		if x == float64(int64(x)) {
			return fmt.Sprint(int64(x))
		}
		return fmt.Sprint(x)
	default:
		return fmt.Sprint(x)
	}
}

func strPtr(v any) *string {
	s := str(v)
	if s == "" {
		return nil
	}
	return &s
}

func nullStr(v any) any {
	if s := str(v); s != "" {
		return s
	}
	return nil
}

func num(v any) int {
	if f, ok := v.(float64); ok {
		return int(f)
	}
	return 0
}

func date(s *string) *time.Time {
	if s == nil || *s == "" {
		return nil
	}
	t, err := time.Parse(time.DateOnly, *s)
	if err != nil {
		return nil
	}
	return &t
}
