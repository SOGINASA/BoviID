package docimport

import (
	"archive/zip"
	"bytes"
	"errors"
	"strings"
	"testing"
	"time"

	"golang.org/x/text/encoding/charmap"
)

var ref = time.Date(2026, 10, 31, 0, 0, 0, 0, time.UTC)

var dict = Dict{
	Diagnoses:   []string{"Мастит", "Эндометрит"},
	Drugs:       []string{"Мастиет форте", "Окситоцин"},
	Groups:      []string{"Дойное 1", "Сухостой", "Раздой"},
	Bulls:       []string{"Зевс", "Атлант"},
	Procedures:  []string{"Исследование на лейкоз", "Вакцинация против сибирской язвы"},
	Technicians: []string{"Иванов А."},
}

func read(t *testing.T, name string, data []byte) []Candidate {
	t.Helper()
	doc, err := Extract(name, data)
	if err != nil {
		t.Fatalf("Extract(%s): %v", name, err)
	}
	return Recognize(doc, Options{RefDate: ref, FileName: name, Dict: dict})
}

func zipOf(t *testing.T, parts map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for name, body := range parts {
		w, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write([]byte(body))
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestTextJournalWithHeadingDate(t *testing.T) {
	text := "12.10.2026 УЗИ\n1914 стельная\n2203 — не стельна\n\n" +
		"Корова 1876 осеменена 14.10 быком Зевс, техник Иванов А., по охоте\n" +
		"Коровы 501, 502 и 503 переведены в Сухостой 20.10.2026\n" +
		"Инв. 777 мастит, Мастиет форте 10 мл, курс 3 дн., молоко 5 дн. 21 октября\n"
	got := read(t, "журнал.txt", []byte(text))
	if len(got) != 7 {
		t.Fatalf("want 7 rows, got %d: %+v", len(got), got)
	}
	check := func(i int, animal, typ, date string) {
		t.Helper()
		c := got[i]
		if c.Animal != animal || c.Type != typ || c.Date != date {
			t.Errorf("row %d = %s %s %s, want %s %s %s (%q)", i, c.Animal, c.Type, c.Date, animal, typ, date, c.Quote)
		}
	}
	check(0, "1914", PregnancyCheck, "2026-10-12")
	check(1, "2203", PregnancyCheck, "2026-10-12")
	check(2, "1876", Insemination, "2026-10-14")
	check(3, "501", Movement, "2026-10-20")
	check(5, "503", Movement, "2026-10-20")
	check(6, "777", Treatment, "2026-10-21")
	if got[0].Fields["result"] != "pregnant" || got[1].Fields["result"] != "open" {
		t.Errorf("results: %v / %v", got[0].Fields, got[1].Fields)
	}
	ins := got[2].Fields
	if ins["bull"] != "Зевс" || ins["technician"] != "Иванов А." || ins["heat_detection"] != "observation" {
		t.Errorf("insemination fields: %v", ins)
	}
	if got[3].Fields["to_group"] != "Сухостой" {
		t.Errorf("movement fields: %v", got[3].Fields)
	}
	tr := got[6].Fields
	if tr["diagnosis"] != "Мастит" || tr["drug"] != "Мастиет форте" || tr["course_days"] != 3 || tr["milk_withdrawal_days"] != 5 || tr["dose"] != "10 мл" {
		t.Errorf("treatment fields: %v", tr)
	}
	if got[0].Ref != "стр. 2" {
		t.Errorf("ref = %q", got[0].Ref)
	}
}

func TestDateWithoutYearNeverInFuture(t *testing.T) {
	got := read(t, "a.txt", []byte("Корова 15 УЗИ стельная 25.12"))
	if len(got) != 1 || got[0].Date != "2025-12-25" {
		t.Fatalf("got %+v", got)
	}
}

func TestCSVWindows1251(t *testing.T) {
	csv := "Ветжурнал\n" +
		"Инв. №;Дата;Диагноз;Препарат;Курс, дн.;Ожидание по молоку, дн.\n" +
		"1914;03.10.2026;мастит;Мастиет форте;3;5\n" +
		";;;;;\n" +
		"2203;2026-10-04;Эндометрит;окситоцин;1;0\n"
	raw, err := charmap.Windows1251.NewEncoder().Bytes([]byte(csv))
	if err != nil {
		t.Fatal(err)
	}
	got := read(t, "вет.csv", raw)
	if len(got) != 2 {
		t.Fatalf("want 2 rows, got %+v", got)
	}
	if got[0].Type != Treatment || got[0].Animal != "1914" || got[0].Date != "2026-10-03" {
		t.Errorf("row 0: %+v", got[0])
	}
	f := got[0].Fields
	if f["diagnosis"] != "Мастит" || f["drug"] != "Мастиет форте" || f["course_days"] != 3 || f["milk_withdrawal_days"] != 5 {
		t.Errorf("fields: %v", f)
	}
	if got[1].Fields["drug"] != "Окситоцин" || got[1].Ref != "стр. 5" {
		t.Errorf("row 1: %+v", got[1])
	}
}

func TestDOCXTableAndParagraphs(t *testing.T) {
	cell := func(s string) string { return `<w:tc><w:p><w:r><w:t>` + s + `</w:t></w:r></w:p></w:tc>` }
	row := func(cells ...string) string {
		var b strings.Builder
		b.WriteString("<w:tr>")
		for _, c := range cells {
			b.WriteString(cell(c))
		}
		b.WriteString("</w:tr>")
		return b.String()
	}
	doc := `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
		`<w:p><w:r><w:t>Отёлы за октябрь</w:t></w:r></w:p>` +
		`<w:tbl>` + row("Инв. №", "Дата отёла", "Ход отёла", "Пол телёнка", "Вес, кг") +
		row("1914", "05.10.2026", "лёгкий", "тёлочка", "38") +
		row("2203", "06.10.2026", "с помощью", "бычок", "41") + `</w:tbl>` +
		`<w:p><w:r><w:t>08.10.2026 корова 3100 отёл тяжёлый, телёнок мёртвый</w:t></w:r></w:p>` +
		`</w:body></w:document>`
	got := read(t, "отёлы.docx", zipOf(t, map[string]string{"word/document.xml": doc}))
	if len(got) != 3 {
		t.Fatalf("want 3 rows, got %+v", got)
	}
	for _, c := range got {
		if c.Type != Calving {
			t.Errorf("type %q for %q", c.Type, c.Quote)
		}
	}
	a := got[0].Fields
	if a["ease"] != "easy" || a["calf_sex"] != "female" || a["calf_alive"] != true || a["calf_weight"] != 38.0 {
		t.Errorf("row 0 fields: %v", a)
	}
	if got[1].Fields["ease"] != "assisted" || got[1].Fields["calf_sex"] != "male" {
		t.Errorf("row 1 fields: %v", got[1].Fields)
	}
	c := got[2]
	if c.Animal != "3100" || c.Date != "2026-10-08" || c.Fields["ease"] != "difficult" || c.Fields["calf_alive"] != false {
		t.Errorf("paragraph row: %+v", c)
	}
	if c.Ref != "абз. 2" || got[0].Ref != "«Таблица 1», стр. 2" {
		t.Errorf("refs: %q, %q", c.Ref, got[0].Ref)
	}
}

func TestXLSXSharedStringsAndDates(t *testing.T) {
	parts := map[string]string{
		"xl/workbook.xml":            `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Осеменения" sheetId="1" r:id="rId1"/></sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
		"xl/sharedStrings.xml":       `<sst><si><t>Инв. №</t></si><si><t>Дата</t></si><si><t>Бык</t></si><si><t>Техник</t></si><si><r><t>Атл</t></r><r><t>ант</t></r></si><si><t>Иванов А.</t></si></sst>`,
		"xl/styles.xml":              `<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
		"xl/worksheets/sheet1.xml": `<worksheet><sheetData>` +
			`<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>` +
			`<row r="2"><c r="A2"><v>1914</v></c><c r="B2" s="1"><v>46301</v></c><c r="C2" t="s"><v>4</v></c><c r="D2" t="s"><v>5</v></c></row>` +
			`<row r="4"><c r="A4" t="inlineStr"><is><t>2203</t></is></c><c r="C4" t="s"><v>4</v></c></row>` +
			`</sheetData></worksheet>`,
	}
	got := read(t, "книга.xlsx", zipOf(t, parts))
	if len(got) != 2 {
		t.Fatalf("want 2 rows, got %+v", got)
	}
	r := got[0]
	if r.Type != Insemination || r.Animal != "1914" || r.Date != "2026-10-06" || r.Fields["bull"] != "Атлант" || r.Fields["technician"] != "Иванов А." {
		t.Errorf("row 0: %+v", r)
	}
	if got[1].Ref != "«Осеменения», стр. 4" || got[1].Date != "" {
		t.Errorf("row 1: %+v", got[1])
	}
}

func TestINZHAndDisposal(t *testing.T) {
	got := read(t, "выбытие.txt", []byte("15.10.2026 KZ T 140827828 продана на мясо, выбраковка по маститу"))
	if len(got) != 1 || got[0].Animal != "KZT140827828" || got[0].Type != Disposal || got[0].Fields["kind"] != "cull_sale" || got[0].Fields["reason"] != "Мастит" {
		t.Fatalf("got %+v", got)
	}
}

func TestUnsupportedFormatsExplainWhatToDo(t *testing.T) {
	for _, name := range []string{"old.xls", "old.doc", "scan.pdf", "x.exe"} {
		_, err := Extract(name, []byte("data"))
		var u *ErrUnsupported
		if !errors.As(err, &u) || u.Message == "" {
			t.Errorf("%s: %v", name, err)
		}
	}
	doc, err := Extract("лист.JPG", []byte{0xFF, 0xD8, 0xFF, 0xE0, 0, 0})
	if err != nil || doc.Kind != KindImage {
		t.Errorf("photo: %v %+v", err, doc)
	}
	if _, err := Extract("лист.jpg", []byte("not an image")); err == nil {
		t.Error("fake photo accepted")
	}
}

func TestShortDiagnosisMatchesFullestCatalogueName(t *testing.T) {
	list := []string{"Мастит клинический", "мастит кл.", "Эндометрит"}
	if got := dictMatch("корова 1861 мастит, Мастиет форте", list); got != "Мастит клинический" {
		t.Errorf("got %q", got)
	}
	if got := dictMatch("лечение хромоты", list); got != "" {
		t.Errorf("unexpected match %q", got)
	}
}
