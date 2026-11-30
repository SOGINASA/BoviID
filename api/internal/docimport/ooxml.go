package docimport

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"math"
	"path"
	"strconv"
	"strings"
	"time"
)

const (
	maxRowsPerTable = 20000
	maxPartBytes    = 64 << 20
)

func openZip(data []byte) (*zip.Reader, error) {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, errNotZip
	}
	return z, nil
}

func zipPart(z *zip.Reader, name string) ([]byte, bool) {
	name = strings.TrimPrefix(name, "/")
	for _, f := range z.File {
		if f.Name == name {
			rc, err := f.Open()
			if err != nil {
				return nil, false
			}
			defer rc.Close()
			b, err := io.ReadAll(io.LimitReader(rc, maxPartBytes))
			return b, err == nil
		}
	}
	return nil, false
}

// ---------------------------------------------------------------- xlsx

type xlsxWorkbook struct {
	Sheets []struct {
		Name string `xml:"name,attr"`
		RID  string `xml:"http://schemas.openxmlformats.org/officeDocument/2006/relationships id,attr"`
	} `xml:"sheets>sheet"`
	Date1904 struct {
		Value string `xml:"date1904,attr"`
	} `xml:"workbookPr"`
}

type xlsxRels struct {
	Rels []struct {
		ID     string `xml:"Id,attr"`
		Target string `xml:"Target,attr"`
	} `xml:"Relationship"`
}

type xlsxStyles struct {
	NumFmts []struct {
		ID   int    `xml:"numFmtId,attr"`
		Code string `xml:"formatCode,attr"`
	} `xml:"numFmts>numFmt"`
	Xfs []struct {
		NumFmtID int `xml:"numFmtId,attr"`
	} `xml:"cellXfs>xf"`
}

func readXLSX(data []byte) ([]Table, error) {
	z, err := openZip(data)
	if err != nil {
		return nil, &ErrUnsupported{"Файл не похож на книгу Excel .xlsx"}
	}
	wbRaw, ok := zipPart(z, "xl/workbook.xml")
	if !ok {
		return nil, &ErrUnsupported{"Файл не похож на книгу Excel .xlsx"}
	}
	var wb xlsxWorkbook
	if xml.Unmarshal(wbRaw, &wb) != nil {
		return nil, &ErrUnsupported{"Книга Excel повреждена"}
	}
	rels := map[string]string{}
	if raw, ok := zipPart(z, "xl/_rels/workbook.xml.rels"); ok {
		var r xlsxRels
		_ = xml.Unmarshal(raw, &r)
		for _, rel := range r.Rels {
			t := rel.Target
			if !strings.HasPrefix(t, "/") {
				t = path.Join("xl", t)
			}
			rels[rel.ID] = strings.TrimPrefix(t, "/")
		}
	}
	shared := readSharedStrings(z)
	dateStyle := readDateStyles(z)
	epoch := time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC)
	if wb.Date1904.Value == "1" || wb.Date1904.Value == "true" {
		epoch = time.Date(1904, 1, 1, 0, 0, 0, 0, time.UTC)
	}

	var tables []Table
	for i, s := range wb.Sheets {
		target := rels[s.RID]
		if target == "" {
			target = "xl/worksheets/sheet" + strconv.Itoa(i+1) + ".xml"
		}
		raw, ok := zipPart(z, target)
		if !ok {
			continue
		}
		t := readSheet(raw, shared, dateStyle, epoch)
		t.Name = s.Name
		if len(t.Rows) > 0 {
			tables = append(tables, t)
		}
	}
	if len(tables) == 0 {
		return nil, &ErrUnsupported{"В книге нет заполненных листов"}
	}
	return tables, nil
}

func readSharedStrings(z *zip.Reader) []string {
	raw, ok := zipPart(z, "xl/sharedStrings.xml")
	if !ok {
		return nil
	}
	var out []string
	d := xml.NewDecoder(bytes.NewReader(raw))
	var cur strings.Builder
	inSI, inT, inRPh := false, false, false
	for {
		tok, err := d.Token()
		if err != nil {
			break
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "si":
				inSI = true
				cur.Reset()
			case "t":
				inT = true
			case "rPh": // phonetic hints are not cell text
				inRPh = true
			}
		case xml.EndElement:
			switch t.Name.Local {
			case "si":
				inSI = false
				out = append(out, cur.String())
			case "t":
				inT = false
			case "rPh":
				inRPh = false
			}
		case xml.CharData:
			if inSI && inT && !inRPh {
				cur.Write(t)
			}
		}
	}
	return out
}

func readDateStyles(z *zip.Reader) map[int]bool {
	out := map[int]bool{}
	raw, ok := zipPart(z, "xl/styles.xml")
	if !ok {
		return out
	}
	var st xlsxStyles
	if xml.Unmarshal(raw, &st) != nil {
		return out
	}
	custom := map[int]bool{}
	for _, f := range st.NumFmts {
		code := strings.ToLower(f.Code)
		// drop quoted literals and colour/locale blocks before looking for date letters
		for _, cut := range []string{`"`, "["} {
			for {
				i := strings.Index(code, cut)
				if i < 0 {
					break
				}
				closer := `"`
				if cut == "[" {
					closer = "]"
				}
				j := strings.Index(code[i+1:], closer)
				if j < 0 {
					code = code[:i]
					break
				}
				code = code[:i] + code[i+j+2:]
			}
		}
		custom[f.ID] = strings.ContainsAny(code, "dy") || (strings.Contains(code, "m") && !strings.Contains(code, "0"))
	}
	for i, xf := range st.Xfs {
		id := xf.NumFmtID
		if (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || custom[id] {
			out[i] = true
		}
	}
	return out
}

// colIndex turns "AB12" into 27 (0-based column).
func colIndex(ref string) int {
	n := 0
	for _, r := range ref {
		if r < 'A' || r > 'Z' {
			break
		}
		n = n*26 + int(r-'A'+1)
	}
	return n - 1
}

func readSheet(raw []byte, shared []string, dateStyle map[int]bool, epoch time.Time) Table {
	var t Table
	d := xml.NewDecoder(bytes.NewReader(raw))
	var row []string
	rowNum := 0
	var cellType, cellRef string
	cellStyle := -1
	var val strings.Builder
	inV, inIS, inT := false, false, false
	next := 0
	for {
		tok, err := d.Token()
		if err != nil {
			break
		}
		switch e := tok.(type) {
		case xml.StartElement:
			switch e.Name.Local {
			case "row":
				row = nil
				next = 0
				rowNum++
				for _, a := range e.Attr {
					if a.Name.Local == "r" {
						if n, err := strconv.Atoi(a.Value); err == nil {
							rowNum = n
						}
					}
				}
			case "c":
				cellType, cellRef, cellStyle = "", "", -1
				val.Reset()
				for _, a := range e.Attr {
					switch a.Name.Local {
					case "t":
						cellType = a.Value
					case "r":
						cellRef = a.Value
					case "s":
						if n, err := strconv.Atoi(a.Value); err == nil {
							cellStyle = n
						}
					}
				}
			case "v":
				inV = true
			case "is":
				inIS = true
			case "t":
				inT = true
			}
		case xml.CharData:
			if inV || (inIS && inT) {
				val.Write(e)
			}
		case xml.EndElement:
			switch e.Name.Local {
			case "v":
				inV = false
			case "is":
				inIS = false
			case "t":
				inT = false
			case "c":
				col := next
				if cellRef != "" {
					col = colIndex(cellRef)
				}
				if col < 0 || col > 200 {
					break
				}
				for len(row) <= col {
					row = append(row, "")
				}
				row[col] = cellText(val.String(), cellType, cellStyle, shared, dateStyle, epoch)
				next = col + 1
			case "row":
				if !blankRow(row) && len(t.Rows) < maxRowsPerTable {
					t.Rows = append(t.Rows, row)
					t.Lines = append(t.Lines, rowNum)
				}
			}
		}
	}
	return t
}

func cellText(v, typ string, style int, shared []string, dateStyle map[int]bool, epoch time.Time) string {
	v = strings.TrimSpace(v)
	switch typ {
	case "s":
		if i, err := strconv.Atoi(v); err == nil && i >= 0 && i < len(shared) {
			return strings.TrimSpace(shared[i])
		}
		return ""
	case "inlineStr", "str", "e":
		return v
	case "b":
		if v == "1" {
			return "да"
		}
		return "нет"
	}
	f, err := strconv.ParseFloat(v, 64)
	if err != nil {
		return v
	}
	if style >= 0 && dateStyle[style] && f > 0 && f < 2958466 {
		days := math.Floor(f)
		return epoch.AddDate(0, 0, int(days)).Format("02.01.2006")
	}
	if f == math.Trunc(f) && math.Abs(f) < 1e15 {
		return strconv.FormatInt(int64(f), 10)
	}
	return strconv.FormatFloat(f, 'f', -1, 64)
}

// ---------------------------------------------------------------- docx

// readDOCX returns the document's tables and its paragraphs outside tables.
// Paragraph numbers count every paragraph, so «абз. 12» points at the same place in Word.
func readDOCX(data []byte) ([]Table, []Line, error) {
	z, err := openZip(data)
	if err != nil {
		return nil, nil, &ErrUnsupported{"Файл не похож на документ Word .docx"}
	}
	raw, ok := zipPart(z, "word/document.xml")
	if !ok {
		return nil, nil, &ErrUnsupported{"Файл не похож на документ Word .docx"}
	}
	d := xml.NewDecoder(bytes.NewReader(raw))
	var tables []Table
	var lines []Line
	var para strings.Builder
	var cell strings.Builder
	var row []string
	tblDepth := 0
	inT := false
	paraN := 0
	rowN := 0
	for {
		tok, err := d.Token()
		if err != nil {
			break
		}
		switch e := tok.(type) {
		case xml.StartElement:
			switch e.Name.Local {
			case "tbl":
				tblDepth++
				if tblDepth == 1 {
					tables = append(tables, Table{Name: "Таблица " + strconv.Itoa(len(tables)+1)})
					rowN = 0
				}
			case "tr":
				if tblDepth == 1 {
					row = nil
					rowN++
				}
			case "tc":
				if tblDepth == 1 {
					cell.Reset()
				}
			case "p":
				para.Reset()
			case "t":
				inT = true
			case "tab":
				para.WriteString(" ")
			case "br", "cr":
				para.WriteString(" ")
			}
		case xml.CharData:
			if inT {
				para.Write(e)
			}
		case xml.EndElement:
			switch e.Name.Local {
			case "t":
				inT = false
			case "p":
				text := strings.TrimSpace(para.String())
				if tblDepth > 0 {
					if text != "" {
						if cell.Len() > 0 {
							cell.WriteString(" ")
						}
						cell.WriteString(text)
					}
				} else {
					paraN++
					if text != "" {
						lines = append(lines, Line{N: paraN, Text: text})
					}
				}
			case "tc":
				if tblDepth == 1 {
					row = append(row, strings.TrimSpace(cell.String()))
				}
			case "tr":
				if tblDepth == 1 && !blankRow(row) {
					t := &tables[len(tables)-1]
					if len(t.Rows) < maxRowsPerTable {
						t.Rows = append(t.Rows, row)
						t.Lines = append(t.Lines, rowN)
					}
				}
			case "tbl":
				tblDepth--
			}
		}
	}
	kept := tables[:0]
	for _, t := range tables {
		if len(t.Rows) > 0 {
			kept = append(kept, t)
		}
	}
	if len(kept) == 0 && len(lines) == 0 {
		return nil, nil, &ErrUnsupported{"В документе нет текста"}
	}
	return kept, lines, nil
}
