// Package docimport reads farm records out of arbitrary documents — spreadsheets, CSV, Word,
// plain text — into draft rows: which animal, which event, which date, which details. It never
// touches the database and never decides anything: every row is checked by a person before it
// becomes an event. Photos of paper journals are kept as attachments; their rows are typed in
// by hand next to the photo.
package docimport

import (
	"bytes"
	"errors"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/encoding/charmap"
	"golang.org/x/text/encoding/unicode"
)

// Kind of a stored document.
const (
	KindTable = "table"
	KindText  = "text"
	KindImage = "image"
)

// ErrUnsupported is returned for formats that cannot be read; the message says what to do.
type ErrUnsupported struct{ Message string }

func (e *ErrUnsupported) Error() string { return e.Message }

// Table is one sheet of a spreadsheet, a CSV file, or one table in a Word document.
type Table struct {
	Name string
	// Rows hold cell text; Rows[i] is source row Line[i].
	Rows  [][]string
	Lines []int
}

// Line is one line of free text with its 1-based number in the document.
type Line struct {
	N    int
	Text string
}

// Document is what Extract found in a file.
type Document struct {
	Kind   string
	MIME   string
	Tables []Table
	Lines  []Line
}

var imageMIME = map[string]string{
	".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
	".heic": "image/heic", ".heif": "image/heif", ".gif": "image/gif",
}

// Accepted lists the extensions the intake takes, for messages and the file picker.
const Accepted = ".xlsx, .xlsm, .csv, .docx, .txt, .jpg, .png, .heic, .webp"

// Extract reads a file by its extension and content.
func Extract(name string, data []byte) (*Document, error) {
	ext := strings.ToLower(filepath.Ext(name))
	if mime, ok := imageMIME[ext]; ok {
		if !looksLikeImage(data) {
			return nil, &ErrUnsupported{"Файл не похож на фотографию"}
		}
		return &Document{Kind: KindImage, MIME: mime}, nil
	}
	switch ext {
	case ".xlsx", ".xlsm":
		tables, err := readXLSX(data)
		if err != nil {
			return nil, err
		}
		return &Document{Kind: KindTable, MIME: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", Tables: tables}, nil
	case ".docx":
		tables, lines, err := readDOCX(data)
		if err != nil {
			return nil, err
		}
		kind := KindText
		if len(tables) > 0 && len(lines) == 0 {
			kind = KindTable
		}
		return &Document{Kind: kind, MIME: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", Tables: tables, Lines: lines}, nil
	case ".csv", ".tsv":
		text := decodeText(data)
		return &Document{Kind: KindTable, MIME: "text/csv", Tables: []Table{readCSV(text)}}, nil
	case ".txt", ".text", ".md":
		text := decodeText(data)
		return &Document{Kind: KindText, MIME: "text/plain", Lines: splitLines(text)}, nil
	case ".xls":
		return nil, &ErrUnsupported{"Старый формат Excel .xls: откройте файл в Excel и сохраните как .xlsx"}
	case ".doc":
		return nil, &ErrUnsupported{"Старый формат Word .doc: откройте файл в Word и сохраните как .docx"}
	case ".pdf":
		return nil, &ErrUnsupported{"PDF не читается автоматически: сохраните его как фото (.jpg) и внесите строки по фото, или экспортируйте в .docx"}
	case ".rtf", ".odt", ".ods":
		return nil, &ErrUnsupported{"Сохраните файл как .docx или .xlsx"}
	}
	return nil, &ErrUnsupported{"Формат не поддерживается. Подходят: " + Accepted}
}

func looksLikeImage(b []byte) bool {
	switch {
	case bytes.HasPrefix(b, []byte{0xFF, 0xD8, 0xFF}),
		bytes.HasPrefix(b, []byte("\x89PNG")),
		bytes.HasPrefix(b, []byte("GIF8")),
		len(b) > 12 && string(b[0:4]) == "RIFF" && string(b[8:12]) == "WEBP",
		len(b) > 12 && string(b[4:8]) == "ftyp":
		return true
	}
	return false
}

// decodeText turns UTF-8 (with or without BOM), UTF-16 or Windows-1251 bytes into text.
// Russian CSV exports from Excel and old Notepad files are usually Windows-1251.
func decodeText(b []byte) string {
	switch {
	case bytes.HasPrefix(b, []byte{0xEF, 0xBB, 0xBF}):
		b = b[3:]
	case bytes.HasPrefix(b, []byte{0xFF, 0xFE}):
		if out, err := unicode.UTF16(unicode.LittleEndian, unicode.UseBOM).NewDecoder().Bytes(b); err == nil {
			return normalizeNewlines(string(out))
		}
	case bytes.HasPrefix(b, []byte{0xFE, 0xFF}):
		if out, err := unicode.UTF16(unicode.BigEndian, unicode.UseBOM).NewDecoder().Bytes(b); err == nil {
			return normalizeNewlines(string(out))
		}
	}
	if utf8.Valid(b) {
		return normalizeNewlines(string(b))
	}
	if out, err := charmap.Windows1251.NewDecoder().Bytes(b); err == nil {
		return normalizeNewlines(string(out))
	}
	return normalizeNewlines(strings.ToValidUTF8(string(b), "?"))
}

func normalizeNewlines(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(s, "\r\n", "\n"), "\r", "\n")
}

func splitLines(text string) []Line {
	var out []Line
	for i, l := range strings.Split(text, "\n") {
		if t := strings.TrimSpace(l); t != "" {
			out = append(out, Line{N: i + 1, Text: t})
		}
	}
	return out
}

// readCSV guesses the delimiter from the first lines; quoted fields may contain it.
func readCSV(text string) Table {
	head := text
	if len(head) > 4000 {
		head = head[:4000]
	}
	delim, best := ',', 0
	for _, d := range []rune{';', '\t', ',', '|'} {
		if n := strings.Count(head, string(d)); n > best {
			delim, best = d, n
		}
	}
	t := Table{Name: "CSV"}
	line := 1
	var row []string
	var cell strings.Builder
	quoted := false
	start := 1
	runes := []rune(text)
	for i := 0; i < len(runes); i++ {
		r := runes[i]
		switch {
		case quoted && r == '"' && i+1 < len(runes) && runes[i+1] == '"':
			cell.WriteRune('"')
			i++
		case r == '"' && cell.Len() == 0 && !quoted:
			quoted = true
		case r == '"' && quoted:
			quoted = false
		case r == delim && !quoted:
			row = append(row, strings.TrimSpace(cell.String()))
			cell.Reset()
		case r == '\n' && !quoted:
			row = append(row, strings.TrimSpace(cell.String()))
			cell.Reset()
			if !blankRow(row) {
				t.Rows = append(t.Rows, row)
				t.Lines = append(t.Lines, start)
			}
			row = nil
			line++
			start = line
		default:
			if r == '\n' {
				line++
			}
			cell.WriteRune(r)
		}
	}
	row = append(row, strings.TrimSpace(cell.String()))
	if !blankRow(row) {
		t.Rows = append(t.Rows, row)
		t.Lines = append(t.Lines, start)
	}
	return t
}

func blankRow(row []string) bool {
	for _, c := range row {
		if strings.TrimSpace(c) != "" {
			return false
		}
	}
	return true
}

var errNotZip = errors.New("not a zip")
