package handler

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

func (h *Handler) batchDTO(b model.ImportBatch) gin.H {
	stats := map[string]any{}
	_ = json.Unmarshal(b.Stats, &stats)

	var user any
	if b.UserID != nil {
		var u model.User
		if h.db.Select("full_name").First(&u, "id = ?", *b.UserID).Error == nil {
			user = u.FullName
		}
	}

	emptyTotals := gin.H{"rows": 0, "accepted": 0, "fixed": 0, "review": 0, "rejected": 0}
	return gin.H{
		"id":                          b.ID,
		"file_name":                   b.FileName,
		"file_sha256":                 b.FileSHA256,
		"started_at":                  b.StartedAt,
		"finished_at":                 b.FinishedAt,
		"status":                      b.Status,
		"user":                        user,
		"totals":                      coalesceJSON(stats["totals"], emptyTotals),
		"sheets":                      coalesceJSON(stats["sheets"], []any{}),
		"new_calves_from_calving_log": 0,
	}
}

func (h *Handler) importsList(c *gin.Context) {
	var batches []model.ImportBatch
	h.db.Order("started_at DESC").Limit(100).Find(&batches)
	out := []gin.H{}
	for _, b := range batches {
		out = append(out, h.batchDTO(b))
	}
	c.JSON(http.StatusOK, out)
}

func (h *Handler) importDetail(c *gin.Context) {
	var b model.ImportBatch
	if h.db.First(&b, "id = ?", c.Param("id")).Error != nil {
		respond.Error(c, http.StatusNotFound, "not_found", "Импорт не найден")
		return
	}
	c.JSON(http.StatusOK, h.batchDTO(b))
}

// uploadImport accepts an .xlsx workbook. A file with a known SHA-256 is reported as a
// duplicate. The Excel importer is not connected yet, so new files are rejected with 503
// before any batch is created and the database is left unchanged.
func (h *Handler) uploadImport(c *gin.Context) {
	maxBytes := h.cfg.UploadMaxBytes
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBytes)

	file, err := c.FormFile("file")
	if err != nil {
		respond.Error(c, http.StatusBadRequest, "validation", "Выберите файл Excel",
			respond.Field("file", "Поле обязательно"))
		return
	}
	if file.Size > maxBytes {
		respond.Error(c, http.StatusRequestEntityTooLarge, "file_too_large", "Файл превышает допустимый размер")
		return
	}
	if !strings.EqualFold(filepath.Ext(file.Filename), ".xlsx") {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Поддерживаются файлы .xlsx",
			respond.Field("file", "Загрузите книгу Excel .xlsx"))
		return
	}

	f, err := file.Open()
	if err != nil {
		respond.Error(c, http.StatusBadRequest, "upload", "Не удалось прочитать файл")
		return
	}
	defer f.Close()
	hash := sha256.New()
	if _, err := io.Copy(hash, io.LimitReader(f, maxBytes+1)); err != nil {
		respond.Error(c, http.StatusBadRequest, "upload", "Не удалось прочитать файл")
		return
	}
	sum := hex.EncodeToString(hash.Sum(nil))

	var existing model.ImportBatch
	if h.db.Where("file_sha256 = ?", sum).First(&existing).Error == nil {
		c.JSON(http.StatusOK, gin.H{
			"duplicate": true,
			"batch":     h.batchDTO(existing),
			"message":   "Этот файл уже загружен. Повторная загрузка не создаст дубликаты.",
		})
		return
	}
	respond.Error(c, http.StatusServiceUnavailable, "import_unavailable",
		"Обработчик Excel пока не настроен; файл не принят и данные не изменены")
}
