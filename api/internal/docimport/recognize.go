package docimport

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
)

// Event types, the same strings as model.Event* (kept here so the package stays independent).
const (
	Insemination   = "insemination"
	PregnancyCheck = "pregnancy_check"
	Calving        = "calving"
	Treatment      = "treatment"
	VetProcedure   = "vet_procedure"
	Movement       = "movement"
	Disposal       = "disposal"
)

// Dict holds the farm's catalogues; values found in the text are matched against them so that
// a draft carries the same spelling as the entry forms.
type Dict struct {
	Diagnoses   []string
	Drugs       []string
	Groups      []string
	Bulls       []string // names and codes
	Procedures  []string
	Technicians []string
}

// Options tune the reading of one file.
type Options struct {
	// RefDate is the farm's current date: a date written without a year gets this year,
	// or the year before when that would put it in the future.
	RefDate  time.Time
	FileName string
	Dict     Dict
	table    string
}

// Candidate is one draft record found in a document.
type Candidate struct {
	// Ref is the human place in the file: «Осеменения», стр. 5 / абз. 3.
	Ref string
	// Table is the sheet or table name when the file has several; Line is the row or paragraph.
	Table  string
	Line   int
	Quote  string
	Type   string
	Animal string
	Date   string
	Fields map[string]any
}

// Recognize turns an extracted document into draft records.
func Recognize(doc *Document, o Options) []Candidate {
	var out []Candidate
	for _, t := range doc.Tables {
		prefix := ""
		if len(doc.Tables) > 1 || (t.Name != "" && t.Name != "CSV") {
			prefix = "«" + t.Name + "», "
		}
		to := o
		if prefix != "" {
			to.table = t.Name
		}
		out = append(out, recognizeTable(t, prefix, to)...)
	}
	if len(doc.Lines) > 0 {
		unit := "стр. "
		if strings.HasSuffix(strings.ToLower(o.FileName), ".docx") {
			unit = "абз. "
		}
		out = append(out, recognizeLines(doc.Lines, unit, o)...)
	}
	return out
}

// ---------------------------------------------------------------- normalisation

func norm(s string) string {
	s = strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(s, "ё", "е"), "Ё", "Е"))
	return strings.Join(strings.Fields(s), " ")
}

// words keeps letters and digits only: «Инв. №» -> «инв №».
func words(s string) string {
	var b strings.Builder
	for _, r := range norm(s) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == '№' {
			b.WriteRune(r)
		} else {
			b.WriteRune(' ')
		}
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

func hasAny(s string, stems ...string) bool {
	for _, st := range stems {
		if strings.Contains(s, st) {
			return true
		}
	}
	return false
}

func clip(s string, n int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= n {
		return string(r)
	}
	return string(r[:n-1]) + "…"
}

// ---------------------------------------------------------------- event type

// typeOf names the event a phrase talks about, or "".
func typeOf(s string) string {
	s = words(s)
	switch {
	case hasAny(s, "выбыл", "выбыт", "продан", "продаж", "пала", "пал ", "падеж", "гибел", "сдох", "забит", "забой", "выбраков", "на мясо", "списан"):
		return Disposal
	case hasAny(s, "отел", "растел", "отелил"):
		return Calving
	case hasAny(s, "осемен", "осем ", "инсемин"):
		return Insemination
	case hasAny(s, "узи", "стельн", "ялов", "на стельность", "ректальн"):
		return PregnancyCheck
	case hasAny(s, "переведен", "перевед", "перевод", "перемещ", "переставлен"):
		return Movement
	case hasAny(s, "вакцин", "привив", "исследован", "взята кровь", "взятие крови", "кровь на", "туберкулин", "аллерги", "обработка", "обработан", "ветмероприят", "дегельминт", "лейкоз", "бруцелл"):
		return VetProcedure
	case hasAny(s, "лечен", "диагноз", "мастит", "эндометрит", "хромот", "пневмон", "диспепс", "кетоз", "введено", "назначен", "препарат", "колол", "укол", "задержание последа"):
		return Treatment
	}
	return ""
}

// typeOfTitle reads a sheet, table or file name such as «Осеменения 2026.xlsx».
func typeOfTitle(s string) string {
	s = words(s)
	switch {
	case hasAny(s, "осемен"):
		return Insemination
	case hasAny(s, "узи", "стельн"):
		return PregnancyCheck
	case hasAny(s, "отел"):
		return Calving
	case hasAny(s, "ветжурнал", "лечен", "болезн", "заболев"):
		return Treatment
	case hasAny(s, "ветмероп", "вакцин", "исследов", "обработ"):
		return VetProcedure
	case hasAny(s, "перемещ", "перевод"):
		return Movement
	case hasAny(s, "выбыт", "выбраков", "продаж"):
		return Disposal
	}
	return ""
}

// ---------------------------------------------------------------- values

var (
	reDateNum  = regexp.MustCompile(`(?:^|[^\d])(\d{1,2})[./\-](\d{1,2})(?:[./\-](\d{2,4}))?(?:[^\d]|$)`)
	reDateISO  = regexp.MustCompile(`(?:^|[^\d])(\d{4})-(\d{2})-(\d{2})(?:[^\d]|$)`)
	reDateWord = regexp.MustCompile(`(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря|янв|фев|мар|апр|июн|июл|авг|сен|сент|окт|ноя|нояб|дек)\.?(?:\s+(\d{4}))?`)
	reINZH     = regexp.MustCompile(`(?i)\b(?:KZ\s*)?T\s*(\d{9})\b`)
	reINZHcyr  = regexp.MustCompile(`(?i)(?:кз|kz)\s*[тt]\s*(\d{9})`)
	reNum      = regexp.MustCompile(`\d+(?:[.,]\d+)?`)
)

var monthWords = map[string]int{
	"января": 1, "янв": 1, "февраля": 2, "фев": 2, "марта": 3, "мар": 3, "апреля": 4, "апр": 4,
	"мая": 5, "июня": 6, "июн": 6, "июля": 7, "июл": 7, "августа": 8, "авг": 8, "сентября": 9,
	"сен": 9, "сент": 9, "октября": 10, "окт": 10, "ноября": 11, "ноя": 11, "нояб": 11,
	"декабря": 12, "дек": 12,
}

func makeDate(y, m, d int, explicitYear bool, ref time.Time) (string, bool) {
	if m < 1 || m > 12 || d < 1 || d > 31 {
		return "", false
	}
	if !explicitYear {
		y = ref.Year()
	} else if y < 100 {
		y += 2000
	}
	if y < 1990 || y > 2100 {
		return "", false
	}
	t := time.Date(y, time.Month(m), d, 0, 0, 0, 0, time.UTC)
	if t.Day() != d {
		return "", false
	}
	if !explicitYear && !ref.IsZero() && t.After(ref) {
		t = t.AddDate(-1, 0, 0)
	}
	return t.Format(time.DateOnly), true
}

// findDate returns the first date in s and the text with that date removed.
func findDate(s string, ref time.Time) (string, string) {
	if m := reDateISO.FindStringSubmatchIndex(s); m != nil {
		y, _ := strconv.Atoi(s[m[2]:m[3]])
		mo, _ := strconv.Atoi(s[m[4]:m[5]])
		d, _ := strconv.Atoi(s[m[6]:m[7]])
		if iso, ok := makeDate(y, mo, d, true, ref); ok {
			return iso, s[:m[2]] + " " + s[m[7]:]
		}
	}
	ls := strings.ToLower(s)
	if m := reDateWord.FindStringSubmatchIndex(ls); m != nil {
		d, _ := strconv.Atoi(ls[m[2]:m[3]])
		mo := monthWords[ls[m[4]:m[5]]]
		y, explicit := 0, m[6] >= 0
		if explicit {
			y, _ = strconv.Atoi(ls[m[6]:m[7]])
		}
		if iso, ok := makeDate(y, mo, d, explicit, ref); ok {
			return iso, s[:m[0]] + " " + s[m[1]:]
		}
	}
	for _, m := range reDateNum.FindAllStringSubmatchIndex(s, -1) {
		d, _ := strconv.Atoi(s[m[2]:m[3]])
		mo, _ := strconv.Atoi(s[m[4]:m[5]])
		y, explicit := 0, m[6] >= 0
		if explicit {
			y, _ = strconv.Atoi(s[m[6]:m[7]])
		}
		// «12.5» without a year is a dose, not a date: require a year or a two-digit month
		if !explicit && m[5]-m[4] < 2 {
			continue
		}
		if iso, ok := makeDate(y, mo, d, explicit, ref); ok {
			end := m[5]
			if explicit {
				end = m[7]
			}
			return iso, s[:m[2]] + " " + s[end:]
		}
	}
	return "", s
}

// parseDateCell reads a whole cell as a date (spreadsheets give «12.10.2026» or «2026-10-12»).
func parseDateCell(s string, ref time.Time) string {
	iso, _ := findDate(s, ref)
	return iso
}

func findINZH(s string) (string, string) {
	for _, re := range []*regexp.Regexp{reINZH, reINZHcyr} {
		if m := re.FindStringSubmatchIndex(s); m != nil {
			return "KZT" + s[m[2]:m[3]], s[:m[0]] + " " + s[m[1]:]
		}
	}
	return "", s
}

// animalRefs finds the animals a phrase is about: an ИНЖ, or inventory numbers after
// «инв», «№», «корова», «тёлка», «нетель»… A list «коровы 1914, 2203 и 1876» gives three.
var reAnimalList = regexp.MustCompile(`(?i)(?:инв\.?\s*(?:№|n|номер)?|№|коров[аыуе]?|кор\.|телк[аиу]|тёлк[аиу]|нетел[ьия]|бычок|бирк[аи]|гол\.|голов[аы]?|животн(?:ое|ые|ых))\s*№?\s*(\d{1,6}(?:(?:\s*[,;]\s*|\s+и\s+)(?:№\s*)?\d{1,6})*)`)

func animalRefs(s string) ([]string, string) {
	if inzh, rest := findINZH(s); inzh != "" {
		return []string{inzh}, rest
	}
	if m := reAnimalList.FindStringSubmatchIndex(s); m != nil {
		var refs []string
		for _, n := range regexp.MustCompile(`\d{1,6}`).FindAllString(s[m[2]:m[3]], -1) {
			if !slices.Contains(refs, n) {
				refs = append(refs, n)
			}
		}
		if len(refs) > 0 {
			return refs, s[:m[0]] + " " + s[m[1]:]
		}
	}
	return nil, s
}

// leadingNumber treats a line that starts with a bare number as «номер — запись»: «1914 УЗИ стельная».
var reLeading = regexp.MustCompile(`^\s*(\d{1,6})(?:\s*[-—–:.)]\s*|\s+)(\D.*)$`)

func dictMatch(text string, list []string) string {
	t := " " + words(text) + " "
	best := ""
	for _, v := range list {
		w := words(v)
		if len([]rune(w)) < 3 {
			continue
		}
		if strings.Contains(t, " "+w+" ") || (len([]rune(w)) >= 6 && strings.Contains(t, w)) {
			if len(w) > len(words(best)) {
				best = v
			}
		}
	}
	if best != "" {
		return best
	}
	// «мастит» in a note means «Мастит клинический» when only one entry starts with that word
	var hits []string
	for _, v := range list {
		first, _, _ := strings.Cut(words(v), " ")
		if len([]rune(first)) >= 5 && strings.Contains(t, " "+first+" ") && !slices.Contains(hits, v) {
			hits = append(hits, v)
		}
	}
	if len(hits) == 1 {
		return hits[0]
	}
	// «Мастит клинический» and «мастит кл.» are spellings of one entry: take the fullest one
	if len(hits) > 1 {
		first, _, _ := strings.Cut(words(hits[0]), " ")
		longest := hits[0]
		for _, h := range hits[1:] {
			f, _, _ := strings.Cut(words(h), " ")
			if f != first {
				return ""
			}
			if len([]rune(h)) > len([]rune(longest)) {
				longest = h
			}
		}
		return longest
	}
	return ""
}

// numberAfter reads «курс 5 дн.» -> 5 for stems such as «курс».
func numberAfter(text string, stems ...string) (int, bool) {
	t := words(text)
	for _, st := range stems {
		i := strings.Index(t, st)
		if i < 0 {
			continue
		}
		rest := t[i+len(st):]
		if m := regexp.MustCompile(`^\D{0,24}?(\d{1,3})`).FindStringSubmatch(rest); m != nil {
			n, _ := strconv.Atoi(m[1])
			return n, true
		}
	}
	return 0, false
}

func afterWord(text string, stems ...string) string {
	t := norm(text)
	for _, st := range stems {
		if i := strings.Index(t, st); i >= 0 {
			rest := t[i+len(st):]
			rest = strings.TrimLeft(rest, " :—-–.,")
			if j := strings.IndexAny(rest, ",;.("); j >= 0 {
				rest = rest[:j]
			}
			if r := strings.TrimSpace(rest); r != "" {
				return r
			}
		}
	}
	return ""
}

func pregnancyResult(s string) string {
	t := words(s)
	switch {
	case hasAny(t, "не стельн", "нестельн", "ялов", "отриц", "пуст"), t == "нет", t == "0", t == "ял":
		return "open"
	case hasAny(t, "стельн", "положит"), t == "да", t == "1", t == "ст":
		return "pregnant"
	}
	if strings.TrimSpace(s) == "+" {
		return "pregnant"
	}
	if strings.TrimSpace(s) == "-" {
		return "open"
	}
	return ""
}

func calvingEase(s string) string {
	t := words(s)
	switch {
	case hasAny(t, "тяжел", "труд", "кесар", "патолог"):
		return "difficult"
	case hasAny(t, "помощ", "родовспом", "с помощью", "оказана"):
		return "assisted"
	case hasAny(t, "легк", "самостоят", "норм", "сам "), t == "сам":
		return "easy"
	}
	return ""
}

func calfSex(s string) string {
	t := words(s)
	switch {
	case hasAny(t, "телочк", "телка", "телоч", "женск"), t == "ж", t == "тел":
		return "female"
	case hasAny(t, "бычок", "бычк", "мужск"), t == "м", t == "б":
		return "male"
	}
	return ""
}

func disposalKind(s string) string {
	t := words(s)
	switch {
	case hasAny(t, "на племя", "племпродаж", "племенн"):
		return "breeding_sale"
	case hasAny(t, "вынужд"):
		return "forced_cull"
	case hasAny(t, "пала", "пал ", "падеж", "гибел", "сдох", "смерт", "погиб"), strings.HasSuffix(t, " пал"):
		return "death"
	case hasAny(t, "выбраков", "брак", "на мясо", "забой", "забит"):
		return "cull_sale"
	case hasAny(t, "продан", "продаж", "реализ"):
		return "sale"
	}
	return ""
}

func heatDetection(s string) string {
	t := words(s)
	switch {
	case hasAny(t, "синхрон", "овсинх", "овсин", "гормон"):
		return "synchronization"
	case hasAny(t, "охот", "наблюд", "естествен", "визуал"):
		return "observation"
	}
	return ""
}

// fillFromText reads type-specific details out of a free phrase.
func fillFromText(typ, text string, d Dict, f map[string]any) {
	switch typ {
	case PregnancyCheck:
		if r := pregnancyResult(text); r != "" {
			f["result"] = r
		}
	case Insemination:
		if b := dictMatch(text, d.Bulls); b != "" {
			f["bull"] = b
		} else if b := afterWord(text, "быком", "бык", "семя", "семенем"); b != "" {
			f["bull"] = b
		}
		if t := dictMatch(text, d.Technicians); t != "" {
			f["technician"] = t
		} else if t := afterWord(text, "техник", "осеменатор", "осеменил", "осеменила"); t != "" {
			f["technician"] = t
		}
		if h := heatDetection(text); h != "" {
			f["heat_detection"] = h
		}
	case Calving:
		if e := calvingEase(text); e != "" {
			f["ease"] = e
		}
		t := words(text)
		if hasAny(t, "мертв", "мертворожд", "мертвый", "мертвая") {
			f["calf_alive"] = false
		} else if sex := calfSex(text); sex != "" {
			f["calf_alive"] = true
			f["calf_sex"] = sex
		}
		if m := regexp.MustCompile(`(\d{1,3}(?:[.,]\d)?)\s*кг`).FindStringSubmatch(norm(text)); m != nil {
			if w, err := strconv.ParseFloat(strings.ReplaceAll(m[1], ",", "."), 64); err == nil {
				f["calf_weight"] = w
			}
		}
	case Treatment:
		if v := dictMatch(text, d.Diagnoses); v != "" {
			f["diagnosis"] = v
		} else if v := afterWord(text, "диагноз"); v != "" {
			f["diagnosis"] = v
		}
		if v := dictMatch(text, d.Drugs); v != "" {
			f["drug"] = v
		} else if v := afterWord(text, "препарат", "введено", "введен", "назначен", "кололи", "колол"); v != "" {
			f["drug"] = v
		}
		if m := regexp.MustCompile(`(\d+(?:[.,]\d+)?)\s*(мл|мг|г|таб|доз)`).FindStringSubmatch(norm(text)); m != nil {
			f["dose"] = m[1] + " " + m[2]
		}
		if n, ok := numberAfter(text, "курс", "лечение"); ok {
			f["course_days"] = n
		}
		if n, ok := numberAfter(text, "молоко", "ожидан", "выведен", "каренц"); ok {
			f["milk_withdrawal_days"] = n
		}
	case VetProcedure:
		if v := dictMatch(text, d.Procedures); v != "" {
			f["procedure"] = v
		}
		t := words(text)
		if hasAny(t, "вакцин", "привив") {
			f["kind"] = "vaccination"
		} else if hasAny(t, "исследов", "кровь", "туберкулин", "аллерги", "лейкоз", "бруцелл", "анализ", "проба") {
			f["kind"] = "test"
		}
		if hasAny(t, "положит", "реагир") {
			f["result"] = "положительный"
		} else if hasAny(t, "отриц") {
			f["result"] = "отрицательный"
		}
	case Movement:
		if g := dictMatch(text, d.Groups); g != "" {
			f["to_group"] = g
		} else if g := afterWord(text, "в группу", "переведена в", "переведен в", "переведены в", "в "); g != "" {
			f["to_group"] = g
		}
	case Disposal:
		if k := disposalKind(text); k != "" {
			f["kind"] = k
		}
		if v := dictMatch(text, d.Diagnoses); v != "" {
			f["reason"] = v
		} else if v := afterWord(text, "причина", "по причине", "из-за"); v != "" {
			f["reason"] = v
		}
	}
}

// ---------------------------------------------------------------- free text

func recognizeLines(lines []Line, unit string, o Options) []Candidate {
	var out []Candidate
	ctxDate := ""
	ctxType := ""
	for _, l := range lines {
		text := l.Text
		date, rest := findDate(text, o.RefDate)
		refs, rest := animalRefs(rest)
		typ := typeOf(text)
		if len(refs) == 0 {
			if m := reLeading.FindStringSubmatch(rest); m != nil && (typ != "" || ctxType != "") {
				refs = []string{m[1]}
			}
		}
		letters := 0
		for _, r := range rest {
			if unicode.IsLetter(r) {
				letters++
			}
		}
		// A heading line such as «12.10.2026» or «УЗИ 12.10» sets the context for the lines below.
		if len(refs) == 0 {
			if date != "" && letters < 25 {
				ctxDate = date
			}
			if typ != "" {
				ctxType = typ
			}
			continue
		}
		if date == "" {
			date = ctxDate
		}
		if typ == "" {
			typ = ctxType
		}
		for _, ref := range refs {
			f := map[string]any{}
			fillFromText(typ, text, o.Dict, f)
			out = append(out, Candidate{
				Ref: unit + strconv.Itoa(l.N), Line: l.N, Table: o.table, Quote: clip(text, 300), Type: typ,
				Animal: ref, Date: date, Fields: f,
			})
		}
	}
	return out
}

// ---------------------------------------------------------------- tables

type column int

const (
	colNone column = iota
	colAnimal
	colINZH
	colDate
	colEvent
	colBull
	colTechnician
	colHeat
	colResult
	colDiagnosis
	colDrug
	colDose
	colCourse
	colWithdrawal
	colToGroup
	colReason
	colDisposalKind
	colEase
	colCalfSex
	colCalfWeight
	colCalfInv
	colCalfAlive
	colProcedure
	colNote
)

// headerColumn maps a header cell to a field. Order matters: specific stems first.
func headerColumn(h string) column {
	h = words(h)
	switch {
	case h == "":
		return colNone
	case hasAny(h, "инж", "индивидуальный номер", "индив номер"):
		return colINZH
	case hasAny(h, "телен", "приплод") && hasAny(h, "инв", "номер", "№", "бирк"):
		return colCalfInv
	case hasAny(h, "рожд"):
		return colNone
	case hasAny(h, "дата", "число"):
		return colDate
	case hasAny(h, "событ", "вид работ", "операц", "действие", "что сделано", "вид записи"):
		return colEvent
	case hasAny(h, "бык", "семя", "производител"):
		return colBull
	case hasAny(h, "техник", "осеменатор", "исполнит"):
		return colTechnician
	case hasAny(h, "охот", "синхрон", "способ"):
		return colHeat
	case hasAny(h, "куда", "в группу", "новая групп", "групп назнач", "переведен"):
		return colToGroup
	case hasAny(h, "диагноз", "болезн", "заболев"):
		return colDiagnosis
	case hasAny(h, "препарат", "лекарств", "средств", "назначен"):
		return colDrug
	case hasAny(h, "доз"):
		return colDose
	case hasAny(h, "курс", "дней лечен", "длительн"):
		return colCourse
	case hasAny(h, "ожидан", "выведен", "молоко", "каренц"):
		return colWithdrawal
	case hasAny(h, "откуда", "из групп", "прежн"):
		return colNone
	case hasAny(h, "вид выбыт", "тип выбыт", "выбыт"):
		return colDisposalKind
	case hasAny(h, "причин", "основан"):
		return colReason
	case hasAny(h, "ход отел", "тяжест", "легкост", "сложност"), h == "ход":
		return colEase
	case h == "пол", hasAny(h, "пол телен", "пол приплод"):
		return colCalfSex
	case strings.HasPrefix(h, "вес"), hasAny(h, "масса", "вес телен"):
		return colCalfWeight
	case hasAny(h, "живой", "мертв", "исход"):
		return colCalfAlive
	case hasAny(h, "результат", "узи", "стельн"):
		return colResult
	case hasAny(h, "мероприят", "вакцин", "исследов", "обработ", "процедур"):
		return colProcedure
	case hasAny(h, "примеч", "комментар", "заметк"):
		return colNote
	case hasAny(h, "кличк", "групп"):
		return colNone
	case hasAny(h, "инв", "бирк", "номер жив", "номер коров", "№ жив", "№ коров", "коров", "животн", "голов"),
		h == "№", h == "номер", h == "n", h == "no":
		return colAnimal
	}
	return colNone
}

// findHeader picks the first of the top rows that names an animal column and at least one more.
func findHeader(t Table) (int, []column) {
	for i := 0; i < len(t.Rows) && i < 12; i++ {
		cols := make([]column, len(t.Rows[i]))
		known, animal := 0, false
		for j, cell := range t.Rows[i] {
			c := headerColumn(cell)
			// keep the first column of each kind; a second «Дата» is usually «дата окончания»
			if c != colNone && slices.Contains(cols[:j], c) {
				c = colNone
			}
			cols[j] = c
			if c != colNone {
				known++
			}
			if c == colAnimal || c == colINZH {
				animal = true
			}
		}
		if animal && known >= 2 {
			return i, cols
		}
	}
	return -1, nil
}

func typeFromColumns(cols []column) string {
	has := func(c column) bool { return slices.Contains(cols, c) }
	switch {
	case has(colBull) || has(colTechnician) || has(colHeat):
		return Insemination
	case has(colDrug) || has(colDiagnosis):
		return Treatment
	case has(colEase) || has(colCalfSex) || has(colCalfInv):
		return Calving
	case has(colDisposalKind):
		return Disposal
	case has(colToGroup):
		return Movement
	case has(colProcedure):
		return VetProcedure
	case has(colResult):
		return PregnancyCheck
	}
	return ""
}

func recognizeTable(t Table, prefix string, o Options) []Candidate {
	hi, cols := findHeader(t)
	if hi < 0 {
		// no recognisable header: read every row as a phrase
		lines := make([]Line, 0, len(t.Rows))
		for i, r := range t.Rows {
			lines = append(lines, Line{N: t.Lines[i], Text: strings.Join(nonEmpty(r), " · ")})
		}
		return recognizeLines(lines, prefix+"стр. ", o)
	}
	tableType := typeOfTitle(t.Name)
	if tableType == "" {
		tableType = typeFromColumns(cols)
	}
	if tableType == "" {
		tableType = typeOfTitle(o.FileName)
	}

	var out []Candidate
	for i := hi + 1; i < len(t.Rows); i++ {
		row := t.Rows[i]
		cell := func(c column) string {
			for j, k := range cols {
				if k == c && j < len(row) {
					return strings.TrimSpace(row[j])
				}
			}
			return ""
		}
		animal := ""
		if v := cell(colINZH); v != "" {
			if inzh, _ := findINZH(v); inzh != "" {
				animal = inzh
			} else {
				animal = strings.ToUpper(strings.Join(strings.Fields(v), ""))
			}
		}
		if animal == "" {
			if v := cell(colAnimal); v != "" {
				if refs, _ := animalRefs("№ " + v); len(refs) > 0 {
					animal = refs[0]
				} else if inzh, _ := findINZH(v); inzh != "" {
					animal = inzh
				}
			}
		}
		quote := strings.Join(nonEmpty(row), " · ")
		if animal == "" {
			continue // subtotal, blank or a second header
		}
		typ := ""
		if v := cell(colEvent); v != "" {
			typ = typeOf(v)
		}
		if typ == "" {
			typ = tableType
		}
		f := map[string]any{}
		// the whole row as a phrase first, then the dedicated columns win
		fillFromText(typ, quote, o.Dict, f)
		set := func(key string, v any) {
			if s, ok := v.(string); ok && s == "" {
				return
			}
			f[key] = v
		}
		switch typ {
		case Insemination:
			if v := cell(colBull); v != "" {
				if b := dictMatch(v, o.Dict.Bulls); b != "" {
					v = b
				}
				set("bull", v)
			}
			set("technician", cell(colTechnician))
			if v := heatDetection(cell(colHeat)); v != "" {
				set("heat_detection", v)
			}
		case PregnancyCheck:
			if v := pregnancyResult(cell(colResult)); v != "" {
				set("result", v)
			}
		case Calving:
			if v := calvingEase(cell(colEase)); v != "" {
				set("ease", v)
			}
			if v := calfSex(cell(colCalfSex)); v != "" {
				set("calf_sex", v)
				if _, ok := f["calf_alive"]; !ok {
					f["calf_alive"] = true
				}
			}
			if v := words(cell(colCalfAlive)); v != "" {
				f["calf_alive"] = !hasAny(v, "мертв", "нет", "пал")
			}
			if v := cell(colCalfInv); v != "" {
				if m := regexp.MustCompile(`\d{1,6}`).FindString(v); m != "" {
					set("calf_inv", m)
				}
			}
			if v := cell(colCalfWeight); v != "" {
				if m := reNum.FindString(v); m != "" {
					if w, err := strconv.ParseFloat(strings.ReplaceAll(m, ",", "."), 64); err == nil {
						f["calf_weight"] = w
					}
				}
			}
		case Treatment:
			if v := cell(colDiagnosis); v != "" {
				if m := dictMatch(v, o.Dict.Diagnoses); m != "" {
					v = m
				}
				set("diagnosis", v)
			}
			if v := cell(colDrug); v != "" {
				if m := dictMatch(v, o.Dict.Drugs); m != "" {
					v = m
				}
				set("drug", v)
			}
			set("dose", cell(colDose))
			if n, err := strconv.Atoi(reNum.FindString(cell(colCourse))); err == nil {
				f["course_days"] = n
			}
			if n, err := strconv.Atoi(reNum.FindString(cell(colWithdrawal))); err == nil {
				f["milk_withdrawal_days"] = n
			}
		case VetProcedure:
			if v := cell(colProcedure); v != "" {
				if m := dictMatch(v, o.Dict.Procedures); m != "" {
					v = m
				}
				set("procedure", v)
			}
			if v := cell(colResult); v != "" {
				set("result", v)
			}
		case Movement:
			if v := cell(colToGroup); v != "" {
				if m := dictMatch(v, o.Dict.Groups); m != "" {
					v = m
				}
				set("to_group", v)
			}
			set("reason", cell(colReason))
		case Disposal:
			if k := disposalKind(cell(colDisposalKind) + " " + cell(colReason)); k != "" {
				set("kind", k)
			}
			set("reason", cell(colReason))
		}
		if v := cell(colNote); v != "" {
			set("note", v)
		}
		date := parseDateCell(cell(colDate), o.RefDate)
		if date == "" {
			date, _ = findDate(quote, o.RefDate)
		}
		out = append(out, Candidate{
			Ref: prefix + "стр. " + strconv.Itoa(t.Lines[i]), Line: t.Lines[i], Table: o.table, Quote: clip(quote, 300),
			Type: typ, Animal: animal, Date: date, Fields: f,
		})
	}
	return out
}

func nonEmpty(row []string) []string {
	out := make([]string, 0, len(row))
	for _, c := range row {
		if c = strings.TrimSpace(c); c != "" {
			out = append(out, c)
		}
	}
	return out
}

// Title is a short Russian name of an event type for messages.
func Title(t string) string {
	switch t {
	case Insemination:
		return "Осеменение"
	case PregnancyCheck:
		return "УЗИ"
	case Calving:
		return "Отёл"
	case Treatment:
		return "Лечение"
	case VetProcedure:
		return "Ветмероприятие"
	case Movement:
		return "Перевод"
	case Disposal:
		return "Выбытие"
	}
	return fmt.Sprintf("«%s»", t)
}
