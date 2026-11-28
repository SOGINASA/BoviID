package handler

import (
	"context"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"time"

	"github.com/boviid/boviid/api/internal/db"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/mlclient"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// Same namespace as ml/boviid_ml/dbload.py: the loader upserts this batch to «done».
var loaderNamespace = uuid.MustParse("6f1c2f8e-4d0b-5b7a-9a51-0c3e8f2b7d10")

func importBatchID(sha string) string {
	return uuid.NewSHA1(loaderNamespace, []byte("batch:"+sha)).String()
}

// startImport accepts a new workbook for an empty database and loads it in the background
// through the ML service (Excel -> cleaning -> one SQL transaction).
func (h *Handler) startImport(c *gin.Context, file *multipart.FileHeader, sha string) {
	u, ok := middleware.CurrentUser(c)
	if !ok {
		return
	}
	if h.rules == nil {
		respond.Error(c, http.StatusServiceUnavailable, "import_unavailable",
			"Сервис импорта не настроен; файл не принят и данные не изменены")
		return
	}
	var animals int64
	if err := h.db.Model(&model.Animal{}).Count(&animals).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось проверить базу")
		return
	}
	if animals > 0 {
		respond.Error(c, http.StatusConflict, "db_not_empty",
			"В базе уже есть данные. Загрузка другого файла заменит их целиком — это делает администратор командой make load-db REPLACE=1")
		return
	}
	var running int64
	h.db.Model(&model.ImportBatch{}).Where("status IN ('queued','running')").Count(&running)
	if running > 0 {
		respond.Error(c, http.StatusConflict, "import_running", "Уже идёт загрузка другого файла. Дождитесь её окончания")
		return
	}
	f, err := file.Open()
	if err != nil {
		respond.Error(c, http.StatusBadRequest, "upload", "Не удалось прочитать файл")
		return
	}
	data, err := io.ReadAll(io.LimitReader(f, h.cfg.UploadMaxBytes+1))
	f.Close()
	if err != nil {
		respond.Error(c, http.StatusBadRequest, "upload", "Не удалось прочитать файл")
		return
	}
	h.db.Where("file_sha256 = ? AND status = 'failed'", sha).Delete(&model.ImportBatch{})
	batch := model.ImportBatch{
		ID: importBatchID(sha), FileName: file.Filename, FileSHA256: sha, Status: "running",
		StartedAt: time.Now(), UserID: &u.ID, Stats: datatypes.JSON(`{}`),
	}
	if err := h.db.Create(&batch).Error; err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось начать импорт")
		return
	}
	h.writeAudit(model.Audit{
		ID: uuid.NewString(), UserID: &u.ID, At: time.Now(), Entity: "import_batch", EntityID: batch.ID,
		Action: "create", Summary: "Загрузка файла " + file.Filename,
	})
	go h.runImport(batch.ID, file.Filename, data)
	c.JSON(http.StatusAccepted, gin.H{"batch": h.batchDTO(batch), "message": "Файл принят, идёт загрузка"})
}

func (h *Handler) runImport(batchID, fileName string, data []byte) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
	defer cancel()
	start := time.Now()
	if _, err := h.rules.ImportWorkbook(ctx, fileName, data); err != nil {
		message := "Не удалось обработать файл"
		var ie *mlclient.ImportError
		if errors.As(err, &ie) {
			message = ie.Message
		}
		h.db.Model(&model.ImportBatch{}).Where("id = ?", batchID).
			Updates(map[string]any{"status": "failed", "finished_at": time.Now(), "error": message})
		h.log.Warn("workbook import failed", "batch_id", batchID, "error", err)
		return
	}
	h.log.Info("workbook imported", "batch_id", batchID, "duration_ms", time.Since(start).Milliseconds())
	// The business date follows the data unless it is pinned by AS_OF_DATE.
	if h.cfg.AsOfDate == "" {
		if latest := db.LatestEventDate(h.db); latest != nil {
			h.setAsOf(latest.Format(time.DateOnly))
		}
	}
	select {
	case h.predictions.queue <- nil:
	default:
	}
}

// sheetTotals sums the per-sheet report when the stats carry no precomputed totals.
func sheetTotals(sheets any) gin.H {
	out := gin.H{"rows": 0.0, "accepted": 0.0, "fixed": 0.0, "review": 0.0, "rejected": 0.0}
	list, _ := sheets.([]any)
	for _, item := range list {
		sheet, _ := item.(map[string]any)
		for key := range out {
			if v, ok := sheet[key].(float64); ok {
				out[key] = out[key].(float64) + v
			}
		}
	}
	return out
}
