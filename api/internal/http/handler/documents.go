package handler

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/docimport"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// Document intake: a batch of files of any kind is read into draft rows. A person checks the
// rows and applies them; each applied row becomes an ordinary event that went through the same
// checks as the entry forms, with the file and line as its source.

const (
	maxDocFilesPerBatch = 60
	maxDocRowsPerFile   = 5000
)

// docRowTypes are the event types a draft row may have, with the permission to apply it.
var docRowTypes = map[string]string{
	model.EventInsemination:   "repro:write",
	model.EventPregnancyCheck: "repro:write",
	model.EventCalving:        "calvings:write",
	model.EventTreatment:      "vet:write",
	model.EventVetProcedure:   "vet:write",
	model.EventMovement:       "movements:write",
	model.EventDisposal:       "disposal:write",
}

// whoMay names the roles that hold a permission, for «нет прав» messages.
var whoMay = map[string]string{
	"repro:write":     "зоотехник",
	"calvings:write":  "зоотехник или оператор",
	"vet:write":       "ветврач",
	"movements:write": "зоотехник или оператор",
	"disposal:write":  "руководитель",
}

// ---------------------------------------------------------------- DTOs

func (h *Handler) docFileDTO(f model.DocFile, counts map[string]int) gin.H {
	return gin.H{
		"id": f.ID, "name": f.Name, "kind": f.Kind, "mime": f.MIME, "size": f.SizeBytes,
		"uploaded_at": f.UploadedAt, "note": f.Note,
		"rows": counts["total"], "ready": counts["ready"], "check": counts["check"],
		"skipped": counts["skipped"], "applied": counts["applied"],
	}
}

func (h *Handler) docRowDTO(r model.DocRow, at time.Time) gin.H {
	fields := map[string]any{}
	_ = json.Unmarshal(r.Fields, &fields)
	var animal any
	if r.AnimalID != nil {
		var a model.Animal
		if h.db.First(&a, "id = ?", *r.AnimalID).Error == nil {
			animal = gin.H{
				"id": a.ID, "inv": h.inventoryNumber(a.ID, at),
				"inzh": nilIfEmpty(h.activeIdentifier(a.ID, identINZH, at)), "name": a.Name, "status": a.Status,
			}
		}
	}
	var date any
	if r.EventDate != nil {
		date = formatDate(*r.EventDate)
	}
	var typ any
	if r.EventType != nil {
		typ = *r.EventType
	}
	return gin.H{
		"id": r.ID, "file_id": r.FileID, "seq": r.Seq, "ref": r.Ref, "quote": r.Quote,
		"type": typ, "animal_ref": r.AnimalRef, "animal": animal, "date": date, "fields": fields,
		"status": r.Status, "problem": r.Problem, "event_id": r.EventID, "applied_at": r.AppliedAt,
	}
}

func (h *Handler) docBatchDTO(b model.DocBatch, withRows bool) gin.H {
	var files []model.DocFile
	h.db.Select("id, batch_id, name, kind, mime, size_bytes, sha256, note, uploaded_by, uploaded_at").
		Where("batch_id = ?", b.ID).Order("uploaded_at, name").Find(&files)
	type count struct {
		FileID string
		Status string
		N      int
	}
	var counts []count
	h.db.Raw(`SELECT file_id, status, count(*) n FROM doc_rows WHERE batch_id = ? GROUP BY file_id, status`, b.ID).Scan(&counts)
	byFile := map[string]map[string]int{}
	total := map[string]int{}
	for _, c := range counts {
		if byFile[c.FileID] == nil {
			byFile[c.FileID] = map[string]int{}
		}
		byFile[c.FileID][c.Status] += c.N
		byFile[c.FileID]["total"] += c.N
		total[c.Status] += c.N
		total["total"] += c.N
	}
	fileList := []gin.H{}
	for _, f := range files {
		fileList = append(fileList, h.docFileDTO(f, byFile[f.ID]))
	}
	var author any
	var u model.User
	if h.db.Select("full_name").First(&u, "id = ?", b.CreatedBy).Error == nil {
		author = u.FullName
	}
	out := gin.H{
		"id": b.ID, "title": b.Title, "created_at": b.CreatedAt, "updated_at": b.UpdatedAt, "user": author,
		"files": fileList,
		"counts": gin.H{
			"total": total["total"], "ready": total["ready"], "check": total["check"],
			"skipped": total["skipped"], "applied": total["applied"],
		},
	}
	if withRows {
		// A record undone in the passport returns to the draft so it can be fixed and applied again.
		var undone []model.DocRow
		h.db.Raw(`SELECT r.* FROM doc_rows r JOIN animal_events e ON e.id = r.event_id
			WHERE r.batch_id = ? AND r.status = 'applied' AND e.deleted_at IS NOT NULL`, b.ID).Scan(&undone)
		for i := range undone {
			r := &undone[i]
			r.EventID, r.AppliedAt, r.Status = nil, nil, "check"
			h.resolveDocRow(r)
			h.db.Save(r)
		}
		var rows []model.DocRow
		h.db.Where("batch_id = ?", b.ID).
			Order("(SELECT f.uploaded_at FROM doc_files f WHERE f.id = doc_rows.file_id), file_id, seq").Find(&rows)
		at := h.businessDate()
		list := make([]gin.H, 0, len(rows))
		for _, r := range rows {
			list = append(list, h.docRowDTO(r, at))
		}
		out["rows"] = list
	}
	return out
}

// ---------------------------------------------------------------- batches

func (h *Handler) docBatchesList(c *gin.Context) {
	var batches []model.DocBatch
	h.db.Order("updated_at DESC").Limit(50).Find(&batches)
	out := []gin.H{}
	for _, b := range batches {
		out = append(out, h.docBatchDTO(b, false))
	}
	c.JSON(http.StatusOK, out)
}

func (h *Handler) createDocBatch(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	var body struct {
		Title string `json:"title"`
	}
	_ = c.ShouldBindJSON(&body)
	title := strings.TrimSpace(body.Title)
	if title == "" {
		title = "Документы от " + time.Now().In(farmLocation()).Format("02.01.2006 15:04")
	}
	if len([]rune(title)) > 120 {
		title = string([]rune(title)[:120])
	}
	now := time.Now()
	b := model.DocBatch{ID: uuid.NewString(), Title: title, CreatedBy: u.ID, CreatedAt: now, UpdatedAt: now}
	if err := h.db.Create(&b).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось создать пакет")
		return
	}
	c.JSON(http.StatusCreated, h.docBatchDTO(b, true))
}

func (h *Handler) requireDocBatch(c *gin.Context) (model.DocBatch, bool) {
	var b model.DocBatch
	if _, err := uuid.Parse(c.Param("id")); err != nil || h.db.First(&b, "id = ?", c.Param("id")).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Пакет документов не найден")
		return b, false
	}
	return b, true
}

func (h *Handler) docBatchDetail(c *gin.Context) {
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	c.JSON(http.StatusOK, h.docBatchDTO(b, true))
}

func (h *Handler) renameDocBatch(c *gin.Context) {
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	var body struct {
		Title string `json:"title"`
	}
	if c.ShouldBindJSON(&body) != nil || strings.TrimSpace(body.Title) == "" {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Укажите название пакета",
			respond.Field("title", "Поле обязательно"))
		return
	}
	title := strings.TrimSpace(body.Title)
	if len([]rune(title)) > 120 {
		title = string([]rune(title)[:120])
	}
	h.db.Model(&b).Updates(map[string]any{"title": title, "updated_at": time.Now()})
	b.Title = title
	c.JSON(http.StatusOK, h.docBatchDTO(b, true))
}

// deleteDocBatch drops a draft. A batch with applied rows is kept: it is the record of where
// those events came from.
func (h *Handler) deleteDocBatch(c *gin.Context) {
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	var applied int64
	h.db.Model(&model.DocRow{}).Where("batch_id = ? AND status = 'applied'", b.ID).Count(&applied)
	if applied > 0 {
		respond.Error(c, http.StatusConflict, "has_applied_rows",
			fmt.Sprintf("Из пакета уже внесено записей: %d. Пакет остаётся как источник этих записей", applied))
		return
	}
	if err := h.db.Delete(&b).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось удалить пакет")
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "Пакет удалён"})
}

// ---------------------------------------------------------------- files

func (h *Handler) docDict() docimport.Dict {
	var d docimport.Dict
	h.db.Table("diagnoses").Order("name").Pluck("name", &d.Diagnoses)
	h.db.Table("drugs").Order("name").Pluck("name", &d.Drugs)
	h.db.Table("groups").Order("sort, name").Pluck("name", &d.Groups)
	h.db.Table("procedure_types").Order("name").Pluck("name", &d.Procedures)
	h.db.Table("staff").Where("role = 'technician'").Order("name").Pluck("name", &d.Technicians)
	var names, codes []string
	h.db.Table("bulls").Pluck("name", &names)
	h.db.Table("bulls").Pluck("code", &codes)
	d.Bulls = append(names, codes...)
	return d
}

// uploadDocFiles takes one or more files (form field «files»). Each is read at once; a file the
// intake cannot read is reported and not stored.
func (h *Handler) uploadDocFiles(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	limit := h.cfg.UploadMaxBytes
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit*4+1<<20)
	form, err := c.MultipartForm()
	if err != nil {
		respond.Error(c, http.StatusRequestEntityTooLarge, "upload",
			fmt.Sprintf("Не удалось принять файлы. За один раз — до %d МБ", (limit*4)>>20))
		return
	}
	headers := append(form.File["files"], form.File["file"]...)
	if len(headers) == 0 {
		respond.Error(c, http.StatusBadRequest, "validation", "Выберите файлы",
			respond.Field("files", "Поле обязательно"))
		return
	}
	var existing int64
	h.db.Model(&model.DocFile{}).Where("batch_id = ?", b.ID).Count(&existing)

	dict := h.docDict()
	ref := h.businessDate()
	type rejected struct {
		Name    string `json:"name"`
		Message string `json:"message"`
	}
	added := []string{}
	rejectedFiles := []rejected{}
	rowsAdded := 0
	for _, fh := range headers {
		name := cleanFileName(fh.Filename)
		if int(existing)+len(added) >= maxDocFilesPerBatch {
			rejectedFiles = append(rejectedFiles, rejected{name, fmt.Sprintf("В пакете уже %d файлов — начните новый пакет", maxDocFilesPerBatch)})
			continue
		}
		if fh.Size > limit {
			rejectedFiles = append(rejectedFiles, rejected{name, fmt.Sprintf("Файл больше %d МБ", limit>>20)})
			continue
		}
		f, err := fh.Open()
		if err != nil {
			rejectedFiles = append(rejectedFiles, rejected{name, "Не удалось прочитать файл"})
			continue
		}
		data, err := io.ReadAll(io.LimitReader(f, limit+1))
		f.Close()
		if err != nil || int64(len(data)) > limit {
			rejectedFiles = append(rejectedFiles, rejected{name, "Не удалось прочитать файл"})
			continue
		}
		if len(data) == 0 {
			rejectedFiles = append(rejectedFiles, rejected{name, "Файл пустой"})
			continue
		}
		sum := sha256.Sum256(data)
		sha := hex.EncodeToString(sum[:])
		var dup int64
		h.db.Model(&model.DocFile{}).Where("batch_id = ? AND sha256 = ?", b.ID, sha).Count(&dup)
		if dup > 0 {
			rejectedFiles = append(rejectedFiles, rejected{name, "Этот файл уже есть в пакете"})
			continue
		}
		doc, err := docimport.Extract(name, data)
		if err != nil {
			var u *docimport.ErrUnsupported
			msg := "Не удалось прочитать файл"
			if errors.As(err, &u) {
				msg = u.Message
			}
			rejectedFiles = append(rejectedFiles, rejected{name, msg})
			continue
		}
		candidates := docimport.Recognize(doc, docimport.Options{RefDate: ref, FileName: name, Dict: dict})
		if len(candidates) > maxDocRowsPerFile {
			candidates = candidates[:maxDocRowsPerFile]
		}
		file := model.DocFile{
			ID: uuid.NewString(), BatchID: b.ID, Name: name, Kind: doc.Kind, MIME: doc.MIME,
			SizeBytes: len(data), SHA256: sha, Data: data, UploadedBy: u.ID, UploadedAt: time.Now(),
		}
		switch {
		case doc.Kind == docimport.KindImage:
			file.Note = ptr("Фото: внесите записи вручную, глядя на снимок")
		case len(candidates) == 0:
			file.Note = ptr("Записей о животных не найдено: нет номеров коров. Можно внести строки вручную")
		}
		err = h.db.Transaction(func(tx *gorm.DB) error {
			if err := tx.Create(&file).Error; err != nil {
				return err
			}
			for i, cand := range candidates {
				row := h.rowFromCandidate(b.ID, file, i+1, cand)
				if err := tx.Create(&row).Error; err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			h.log.Error("document intake failed", "batch_id", b.ID, "error", err)
			rejectedFiles = append(rejectedFiles, rejected{name, "Не удалось сохранить файл"})
			continue
		}
		added = append(added, name)
		rowsAdded += len(candidates)
	}
	if len(added) > 0 {
		h.db.Model(&b).Update("updated_at", time.Now())
		h.writeAudit(model.Audit{
			ID: uuid.NewString(), UserID: &u.ID, At: time.Now(), Entity: "doc_batch", EntityID: b.ID,
			Action: "update", Summary: fmt.Sprintf("Добавлены документы (%d): %s", len(added), strings.Join(added, ", ")),
		})
	}
	// Rejected files are listed in the answer; the request itself succeeds so that the page can
	// show which files were taken and which were not.
	message := fmt.Sprintf("Добавлено файлов: %d, найдено записей: %d", len(added), rowsAdded)
	if len(added) == 0 {
		message = "Ни один файл не добавлен"
	}
	c.JSON(http.StatusOK, gin.H{
		"batch": h.docBatchDTO(b, true), "added": added, "rejected": rejectedFiles,
		"rows_added": rowsAdded, "message": message,
	})
}

var reUnsafeName = regexp.MustCompile(`[\x00-\x1f/\\:*?"<>|]`)

func cleanFileName(name string) string {
	name = strings.TrimSpace(reUnsafeName.ReplaceAllString(name, "_"))
	if name == "" {
		name = "файл"
	}
	if r := []rune(name); len(r) > 120 {
		name = string(r[:120])
	}
	return name
}

func ptr[T any](v T) *T { return &v }

func (h *Handler) rowFromCandidate(batchID string, f model.DocFile, seq int, cand docimport.Candidate) model.DocRow {
	label := f.Name
	if cand.Table != "" {
		label = f.Name + " · " + cand.Table
	}
	fields, _ := json.Marshal(cand.Fields)
	row := model.DocRow{
		ID: uuid.NewString(), BatchID: batchID, FileID: f.ID, Seq: seq, Ref: cand.Ref,
		SourceLabel: label, Line: cand.Line, Quote: cand.Quote, AnimalRef: cand.Animal,
		Fields: datatypes.JSON(fields), UpdatedAt: time.Now(),
	}
	if cand.Type != "" {
		row.EventType = &cand.Type
	}
	if t, err := time.Parse(time.DateOnly, cand.Date); err == nil {
		row.EventDate = &t
	}
	h.resolveDocRow(&row)
	return row
}

func (h *Handler) requireDocFile(c *gin.Context, b model.DocBatch) (model.DocFile, bool) {
	var f model.DocFile
	if _, err := uuid.Parse(c.Param("fileId")); err != nil ||
		h.db.Where("batch_id = ? AND id = ?", b.ID, c.Param("fileId")).First(&f).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Файл не найден")
		return f, false
	}
	return f, true
}

// deleteDocFile removes a file and its draft rows. A file that already gave applied records
// stays as their source.
func (h *Handler) deleteDocFile(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	f, ok := h.requireDocFile(c, b)
	if !ok {
		return
	}
	var applied int64
	h.db.Model(&model.DocRow{}).Where("file_id = ? AND status = 'applied'", f.ID).Count(&applied)
	if applied > 0 {
		respond.Error(c, http.StatusConflict, "has_applied_rows",
			fmt.Sprintf("Из файла уже внесено записей: %d. Файл остаётся источником этих записей — можно пропустить остальные строки", applied))
		return
	}
	if err := h.db.Where("id = ?", f.ID).Delete(&model.DocFile{}).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось удалить файл")
		return
	}
	h.db.Model(&b).Update("updated_at", time.Now())
	h.writeAudit(model.Audit{
		ID: uuid.NewString(), UserID: &u.ID, At: time.Now(), Entity: "doc_batch", EntityID: b.ID,
		Action: "delete", Summary: "Удалён файл " + f.Name,
	})
	c.JSON(http.StatusOK, gin.H{"batch": h.docBatchDTO(b, true), "message": "Файл «" + f.Name + "» удалён"})
}

// docFileContent returns the original file (photos are shown next to the rows typed from them).
func (h *Handler) docFileContent(c *gin.Context) {
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	f, ok := h.requireDocFile(c, b)
	if !ok {
		return
	}
	disposition := "attachment"
	if f.Kind == docimport.KindImage {
		disposition = "inline"
	}
	c.Header("Content-Disposition", disposition+`; filename*=UTF-8''`+urlPathEscape(f.Name))
	c.Header("Cache-Control", "private, max-age=3600")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(http.StatusOK, f.MIME, f.Data)
}

func urlPathEscape(s string) string {
	var b strings.Builder
	for _, by := range []byte(s) {
		if (by >= 'a' && by <= 'z') || (by >= 'A' && by <= 'Z') || (by >= '0' && by <= '9') || strings.IndexByte("-._~", by) >= 0 {
			b.WriteByte(by)
		} else {
			fmt.Fprintf(&b, "%%%02X", by)
		}
	}
	return b.String()
}

// ---------------------------------------------------------------- rows

type docRowInput struct {
	FileID           *string         `json:"file_id"`
	Type             *string         `json:"type"`
	AnimalRef        *string         `json:"animal_ref"`
	Date             *string         `json:"date"`
	Fields           *map[string]any `json:"fields"`
	Skipped          *bool           `json:"skipped"`
	ConfirmDuplicate *bool           `json:"confirm_duplicate"`
}

// applyRowInput copies the edited values onto the row and checks it again.
func (h *Handler) applyRowInput(c *gin.Context, row *model.DocRow, in docRowInput) bool {
	if in.Type != nil {
		t := strings.TrimSpace(*in.Type)
		if t == "" {
			row.EventType = nil
		} else if _, ok := docRowTypes[t]; ok {
			row.EventType = &t
		} else {
			respond.Error(c, http.StatusUnprocessableEntity, "validation", "Неизвестный вид записи",
				respond.Field("type", "Выберите вид записи"))
			return false
		}
	}
	if in.AnimalRef != nil {
		row.AnimalRef = strings.TrimSpace(*in.AnimalRef)
		if len([]rune(row.AnimalRef)) > 40 {
			row.AnimalRef = string([]rune(row.AnimalRef)[:40])
		}
	}
	if in.Date != nil {
		if strings.TrimSpace(*in.Date) == "" {
			row.EventDate = nil
		} else if t, err := time.Parse(time.DateOnly, *in.Date); err == nil {
			row.EventDate = &t
		} else {
			respond.Error(c, http.StatusUnprocessableEntity, "validation", "Проверьте дату",
				respond.Field("date", "Ожидается формат ГГГГ-ММ-ДД"))
			return false
		}
	}
	fields := map[string]any{}
	_ = json.Unmarshal(row.Fields, &fields)
	if in.Fields != nil {
		fields = map[string]any{}
		for k, v := range *in.Fields {
			if len(k) <= 40 {
				fields[k] = v
			}
		}
	}
	if in.ConfirmDuplicate != nil {
		if *in.ConfirmDuplicate {
			fields["confirm_duplicate"] = true
		} else {
			delete(fields, "confirm_duplicate")
		}
	}
	raw, _ := json.Marshal(fields)
	if len(raw) > 8<<10 {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Слишком много данных в одной записи")
		return false
	}
	row.Fields = datatypes.JSON(raw)
	row.UpdatedAt = time.Now()
	h.resolveDocRow(row)
	if in.Skipped != nil && *in.Skipped {
		row.Status = "skipped"
	}
	return true
}

// addDocRow adds a row typed in by hand, usually from a photo of a paper journal.
func (h *Handler) addDocRow(c *gin.Context) {
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	var in docRowInput
	if c.ShouldBindJSON(&in) != nil || in.FileID == nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Укажите файл, к которому относится запись")
		return
	}
	var f model.DocFile
	if _, err := uuid.Parse(*in.FileID); err != nil ||
		h.db.Select("id, name").Where("batch_id = ? AND id = ?", b.ID, *in.FileID).First(&f).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Файл не найден")
		return
	}
	var seq int
	h.db.Model(&model.DocRow{}).Where("file_id = ?", f.ID).Select("coalesce(max(seq), 0)").Scan(&seq)
	var manual int64
	h.db.Model(&model.DocRow{}).Where("file_id = ? AND ref LIKE 'вручную%'", f.ID).Count(&manual)
	row := model.DocRow{
		ID: uuid.NewString(), BatchID: b.ID, FileID: f.ID, Seq: seq + 1,
		Ref: "вручную, запись " + strconv.Itoa(int(manual)+1), SourceLabel: f.Name, Line: int(manual) + 1,
		Fields: datatypes.JSON(`{}`),
	}
	if !h.applyRowInput(c, &row, in) {
		return
	}
	if err := h.db.Create(&row).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось сохранить запись")
		return
	}
	h.db.Model(&b).Update("updated_at", time.Now())
	c.JSON(http.StatusCreated, gin.H{"row": h.docRowDTO(row, h.businessDate())})
}

func (h *Handler) requireDocRow(c *gin.Context, b model.DocBatch) (model.DocRow, bool) {
	var r model.DocRow
	if _, err := uuid.Parse(c.Param("rowId")); err != nil ||
		h.db.Where("batch_id = ? AND id = ?", b.ID, c.Param("rowId")).First(&r).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Запись не найдена")
		return r, false
	}
	if r.Status == "applied" {
		respond.Error(c, http.StatusConflict, "already_applied",
			"Запись уже внесена в паспорт. Исправить её можно в паспорте животного")
		return r, false
	}
	return r, true
}

func (h *Handler) updateDocRow(c *gin.Context) {
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	row, ok := h.requireDocRow(c, b)
	if !ok {
		return
	}
	var in docRowInput
	if c.ShouldBindJSON(&in) != nil {
		respond.Error(c, http.StatusBadRequest, "invalid_json", "Некорректный JSON")
		return
	}
	if !h.applyRowInput(c, &row, in) {
		return
	}
	if err := h.db.Save(&row).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось сохранить запись")
		return
	}
	c.JSON(http.StatusOK, gin.H{"row": h.docRowDTO(row, h.businessDate())})
}

func (h *Handler) deleteDocRow(c *gin.Context) {
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	row, ok := h.requireDocRow(c, b)
	if !ok {
		return
	}
	h.db.Delete(&row)
	c.JSON(http.StatusOK, gin.H{"message": "Строка удалена"})
}

// ---------------------------------------------------------------- resolution

// resolveDocRow finds the animal and catalogue entries for a row and sets its status:
// «ready» when the record would be accepted by the entry form, «check» with the reason otherwise.
// A row the person skipped stays skipped.
func (h *Handler) resolveDocRow(row *model.DocRow) {
	skipped := row.Status == "skipped"
	row.AnimalID = nil
	problem := ""
	set := func(p string) {
		if problem == "" {
			problem = p
		}
	}
	if id, msg := h.findAnimalByRef(row.AnimalRef); id != "" {
		row.AnimalID = &id
	} else {
		set(msg)
	}
	if row.EventType == nil || *row.EventType == "" {
		set("Укажите, что это за запись")
	}
	if row.EventDate == nil {
		set("Укажите дату")
	} else if row.EventDate.After(localToday()) {
		set("Дата позже сегодняшней — проверьте год")
	}
	if problem == "" {
		payload, p := h.docPayload(row)
		if p != "" {
			set(p)
		} else if msg, _ := h.eventProblem(*row.EventType, *row.EventDate, payload); msg != "" {
			set(msg)
		}
	}
	if problem == "" {
		fields := map[string]any{}
		_ = json.Unmarshal(row.Fields, &fields)
		if fields["confirm_duplicate"] != true {
			var n int64
			h.db.Model(&model.Event{}).
				Where("animal_id = ? AND type = ? AND event_date = ? AND deleted_at IS NULL", *row.AnimalID, *row.EventType, *row.EventDate).
				Count(&n)
			if n > 0 {
				set("Такая запись на эту дату уже есть в паспорте")
			}
		}
	}
	switch {
	case skipped:
		row.Status = "skipped"
	case problem == "":
		row.Status = "ready"
	default:
		row.Status = "check"
	}
	if problem == "" {
		row.Problem = nil
	} else {
		row.Problem = &problem
	}
}

var reDigitsOnly = regexp.MustCompile(`^\d{1,6}$`)

// findAnimalByRef finds an animal in the herd by ИНЖ or current inventory number.
func (h *Handler) findAnimalByRef(ref string) (string, string) {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return "", "Укажите номер животного"
	}
	compact := strings.ToUpper(strings.Join(strings.Fields(ref), ""))
	compact = strings.TrimPrefix(strings.TrimPrefix(compact, "№"), "ИНВ.")
	var ids []string
	if strings.HasPrefix(compact, "KZ") || strings.HasPrefix(compact, "T") || len(compact) > 6 {
		inzh := compact
		if strings.HasPrefix(inzh, "T") {
			inzh = "KZ" + inzh
		}
		h.db.Model(&model.Identifier{}).Distinct("animal_id").Where("kind = ? AND value = ?", identINZH, inzh).Pluck("animal_id", &ids)
		if len(ids) == 0 {
			return "", "ИНЖ " + ref + " не найден"
		}
	} else if reDigitsOnly.MatchString(compact) {
		date := h.businessDate()
		h.db.Raw(`SELECT DISTINCT i.animal_id FROM animal_identifiers i
			JOIN animals a ON a.id = i.animal_id
			WHERE i.kind = 'inventory' AND i.value = ? AND a.status = 'in_herd'
				AND i.valid_from <= ? AND (i.valid_to IS NULL OR i.valid_to >= ?)`, compact, date, date).
			Scan(&ids)
		if len(ids) == 0 {
			var gone int64
			h.db.Raw(`SELECT count(DISTINCT i.animal_id) FROM animal_identifiers i
				JOIN animals a ON a.id = i.animal_id
				WHERE i.kind = 'inventory' AND i.value = ? AND a.status <> 'in_herd'`, compact).Scan(&gone)
			if gone > 0 {
				return "", "Животное № " + compact + " уже выбыло"
			}
			return "", "Животного № " + compact + " нет в стаде"
		}
	} else {
		return "", "Номер «" + ref + "» не похож на инв. № или ИНЖ"
	}
	if len(ids) > 1 {
		return "", "Номер " + ref + " у нескольких животных — укажите ИНЖ"
	}
	var a model.Animal
	if h.db.Select("id, status").First(&a, "id = ?", ids[0]).Error != nil {
		return "", "Животное не найдено"
	}
	if a.Status != "in_herd" {
		return "", "Животное уже выбыло"
	}
	return a.ID, ""
}

// docPayload turns the row's fields into the payload the entry form would send, matching
// bulls, drugs, procedures and groups with the catalogues.
func (h *Handler) docPayload(row *model.DocRow) (map[string]any, string) {
	fields := map[string]any{}
	_ = json.Unmarshal(row.Fields, &fields)
	p := map[string]any{}
	for k, v := range fields {
		switch k {
		case "bull", "confirm_duplicate", "note":
			continue
		}
		p[k] = v
	}
	p["date"] = formatDate(*row.EventDate)
	switch *row.EventType {
	case model.EventInsemination:
		bull := stringValue(fields["bull"])
		if bull == "" && stringValue(p["bull_id"]) == "" {
			return p, "Укажите быка"
		}
		if bull != "" {
			var ids []string
			h.db.Raw(`SELECT id FROM bulls WHERE lower(code) = lower(?) OR lower(name) = lower(?)
				UNION SELECT bull_id FROM bull_aliases WHERE lower(alias) = lower(?)`, bull, bull, bull).Scan(&ids)
			if len(ids) != 1 {
				return p, "Бык «" + bull + "» не найден в справочнике"
			}
			p["bull_id"] = ids[0]
		}
	case model.EventTreatment:
		if drug := stringValue(p["drug"]); drug != "" {
			var d struct {
				Name       string
				CourseDays int
				Withdrawal int
			}
			if h.db.Raw(`SELECT name, default_course_days course_days, default_milk_withdrawal_days withdrawal
				FROM drugs WHERE lower(name) = lower(?)`, drug).Scan(&d); d.Name != "" {
				p["drug"] = d.Name
				if _, ok := p["course_days"]; !ok {
					p["course_days"] = d.CourseDays
				}
				if _, ok := p["milk_withdrawal_days"]; !ok {
					p["milk_withdrawal_days"] = d.Withdrawal
				}
			}
		}
		if _, ok := p["course_days"]; !ok && stringValue(p["drug"]) != "" {
			return p, "Укажите курс лечения в днях"
		}
		if _, ok := p["milk_withdrawal_days"]; !ok && stringValue(p["drug"]) != "" {
			return p, "Укажите срок ожидания по молоку"
		}
	case model.EventVetProcedure:
		if proc := stringValue(p["procedure"]); proc != "" {
			var pt struct{ Name, Kind string }
			if h.db.Raw(`SELECT name, kind FROM procedure_types WHERE lower(name) = lower(?)`, proc).Scan(&pt); pt.Name != "" {
				p["procedure"] = pt.Name
				if stringValue(p["kind"]) == "" && (pt.Kind == "test" || pt.Kind == "vaccination") {
					p["kind"] = pt.Kind
				}
			}
		}
	case model.EventMovement:
		if g := stringValue(p["to_group"]); g != "" {
			var names []string
			h.db.Raw(`SELECT name FROM groups WHERE lower(name) = lower(?)
				UNION SELECT g.name FROM group_aliases a JOIN groups g ON g.id = a.group_id WHERE lower(a.alias) = lower(?)`, g, g).
				Scan(&names)
			if len(names) != 1 {
				return p, "Группа «" + g + "» не найдена"
			}
			p["to_group"] = names[0]
		}
	}
	return p, ""
}

// ---------------------------------------------------------------- apply

// applyDocRows writes every ready row (or the listed ones) as an event. Rows are re-checked
// first: the herd may have changed since the file was read.
func (h *Handler) applyDocRows(c *gin.Context) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	b, ok := h.requireDocBatch(c)
	if !ok {
		return
	}
	var body struct {
		RowIDs []string `json:"row_ids"`
	}
	_ = c.ShouldBindJSON(&body)
	q := h.db.Where("batch_id = ? AND status = 'ready'", b.ID)
	if len(body.RowIDs) > 0 {
		q = q.Where("id IN ?", body.RowIDs)
	}
	var rows []model.DocRow
	// Oldest first: an insemination must be on record before the scan that checks it.
	q.Order("event_date, (SELECT f.uploaded_at FROM doc_files f WHERE f.id = doc_rows.file_id), file_id, seq").Find(&rows)
	if len(rows) == 0 {
		respond.Error(c, http.StatusUnprocessableEntity, "nothing_to_apply", "Нет готовых записей: сначала проверьте строки")
		return
	}
	names := map[string]string{}
	var files []model.DocFile
	h.db.Select("id, name").Where("batch_id = ?", b.ID).Find(&files)
	for _, f := range files {
		names[f.ID] = f.Name
	}

	applied, check, forbidden, failed := 0, 0, 0, 0
	byType := map[string]int{}
	animals := map[string]bool{}
	for i := range rows {
		row := &rows[i]
		h.resolveDocRow(row)
		if row.Status != "ready" {
			h.db.Save(row)
			check++
			continue
		}
		perm := docRowTypes[*row.EventType]
		if !auth.Can(u.Role, perm) {
			msg := "Нет прав вносить «" + docimport.Title(*row.EventType) + "». Вносит " + whoMay[perm]
			row.Problem = &msg
			h.db.Model(row).Update("problem", msg)
			forbidden++
			continue
		}
		payload, _ := h.docPayload(row)
		_, _ = h.eventProblem(*row.EventType, *row.EventDate, payload) // fills treatment dates
		var a model.Animal
		if h.db.First(&a, "id = ?", *row.AnimalID).Error != nil {
			check++
			continue
		}
		ev := &manualEvent{animal: a, user: u, date: *row.EventDate, payload: payload}
		label, line := row.SourceLabel, row.Line
		if label == "" {
			label = names[row.FileID]
		}
		err := h.db.Transaction(func(tx *gorm.DB) error {
			if err := h.saveEvent(tx, *row.EventType, ev); err != nil {
				return err
			}
			rawDoc, _ := json.Marshal(map[string]any{
				"document": names[row.FileID], "ref": row.Ref, "quote": row.Quote, "batch": b.Title,
				"payload": payload,
			})
			if err := tx.Model(&ev.event).Updates(map[string]any{
				"source_sheet": label, "source_row": line, "raw": datatypes.JSON(rawDoc),
			}).Error; err != nil {
				return err
			}
			now := time.Now()
			return tx.Model(row).Updates(map[string]any{
				"status": "applied", "problem": nil, "event_id": ev.event.ID, "applied_at": now, "updated_at": now,
				"animal_id": a.ID,
			}).Error
		})
		if err != nil {
			h.log.Error("document row apply failed", "row_id", row.ID, "error", err)
			msg := "Не удалось внести запись — проверьте её и повторите"
			h.db.Model(row).Updates(map[string]any{"status": "check", "problem": msg})
			failed++
			continue
		}
		applied++
		byType[*row.EventType]++
		animals[a.ID] = true
	}
	for id := range animals {
		h.refreshPredictionsAsync(id)
	}
	h.db.Model(&b).Update("updated_at", time.Now())
	if applied > 0 {
		parts := []string{}
		for t, n := range byType {
			parts = append(parts, fmt.Sprintf("%s — %d", docimport.Title(t), n))
		}
		h.writeAudit(model.Audit{
			ID: uuid.NewString(), UserID: &u.ID, At: time.Now(), Entity: "doc_batch", EntityID: b.ID,
			Action: "create", Summary: fmt.Sprintf("Внесено из документов «%s»: %d (%s)", b.Title, applied, strings.Join(parts, ", ")),
		})
	}
	message := fmt.Sprintf("Внесено записей: %d", applied)
	if check+failed > 0 {
		message += fmt.Sprintf(". Требуют проверки: %d", check+failed)
	}
	if forbidden > 0 {
		message += fmt.Sprintf(". Внесёт другой специалист: %d", forbidden)
	}
	c.JSON(http.StatusOK, gin.H{
		"applied": applied, "check": check, "forbidden": forbidden, "failed": failed,
		"message": message, "batch": h.docBatchDTO(b, true),
	})
}
