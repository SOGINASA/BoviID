package main

import (
	"context"
	"errors"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/mlclient"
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
func startImport(c *gin.Context, fileName, sha string) {
	u, ok := current(c)
	if !ok {
		return
	}
	if rulesClient == nil {
		fail(c, http.StatusServiceUnavailable, "import_unavailable", "Сервис импорта не настроен; файл не принят и данные не изменены")
		return
	}
	var animals int64
	if err := database.Model(&Animal{}).Count(&animals).Error; err != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось проверить базу")
		return
	}
	if animals > 0 {
		fail(c, http.StatusConflict, "db_not_empty", "В базе уже есть данные. Загрузка другого файла заменит их целиком — это делает администратор командой make load-db REPLACE=1")
		return
	}
	var running int64
	database.Model(&ImportBatch{}).Where("status IN ('queued','running')").Count(&running)
	if running > 0 {
		fail(c, http.StatusConflict, "import_running", "Уже идёт загрузка другого файла. Дождитесь её окончания")
		return
	}
	header, err := c.FormFile("file")
	if err != nil {
		fail(c, http.StatusBadRequest, "upload", "Не удалось прочитать файл")
		return
	}
	f, err := header.Open()
	if err != nil {
		fail(c, http.StatusBadRequest, "upload", "Не удалось прочитать файл")
		return
	}
	data, err := io.ReadAll(io.LimitReader(f, int64(envInt("UPLOAD_MAX_BYTES", 20<<20))+1))
	f.Close()
	if err != nil {
		fail(c, http.StatusBadRequest, "upload", "Не удалось прочитать файл")
		return
	}
	database.Where("file_sha256 = ? AND status = 'failed'", sha).Delete(&ImportBatch{})
	batch := ImportBatch{ID: importBatchID(sha), FileName: fileName, FileSHA256: sha, Status: "running", StartedAt: time.Now(), UserID: &u.ID, Stats: datatypes.JSON(`{}`)}
	if err := database.Create(&batch).Error; err != nil {
		fail(c, http.StatusInternalServerError, "internal", "Не удалось начать импорт")
		return
	}
	database.Create(&Audit{ID: uuid.NewString(), UserID: &u.ID, At: time.Now(), Entity: "import_batch", EntityID: batch.ID, Action: "create", Summary: "Загрузка файла " + fileName})
	go runImport(batch.ID, fileName, data)
	c.JSON(http.StatusAccepted, gin.H{"batch": batchDTO(batch), "message": "Файл принят, идёт загрузка"})
}

func runImport(batchID, fileName string, data []byte) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
	defer cancel()
	start := time.Now()
	_, err := rulesClient.ImportWorkbook(ctx, fileName, data)
	if err != nil {
		message := "Не удалось обработать файл"
		var ie *mlclient.ImportError
		if errors.As(err, &ie) {
			message = ie.Message
		}
		now := time.Now()
		database.Model(&ImportBatch{}).Where("id = ?", batchID).Updates(map[string]any{"status": "failed", "finished_at": now, "error": message})
		logger.Warn("workbook import failed", "batch_id", batchID, "error", err)
		return
	}
	logger.Info("workbook imported", "batch_id", batchID, "duration_ms", time.Since(start).Milliseconds())
	// The business date follows the data unless it is pinned by AS_OF_DATE.
	if strings.TrimSpace(os.Getenv("AS_OF_DATE")) == "" {
		var latest *time.Time
		if database.Raw("SELECT max(event_date) FROM animal_events WHERE deleted_at IS NULL").Scan(&latest).Error == nil && latest != nil && !latest.IsZero() {
			asOfDate = latest.Format("2006-01-02")
		}
	}
	select {
	case refreshQueue <- nil:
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
