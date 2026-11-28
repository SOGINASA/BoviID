package model

import (
	"time"

	"gorm.io/datatypes"
)

// ImportBatch is one uploaded Excel workbook.
type ImportBatch struct {
	ID         string `gorm:"primaryKey;type:uuid"`
	FileName   string
	FileSHA256 string `gorm:"uniqueIndex"`
	Status     string
	StartedAt  time.Time
	FinishedAt *time.Time
	UserID     *string `gorm:"type:uuid"`
	Stats      datatypes.JSON
	Error      *string
}

func (ImportBatch) TableName() string { return "import_batches" }

// ImportIssue is a source row that needs a human decision.
type ImportIssue struct {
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
	Resolution datatypes.JSON
}

func (ImportIssue) TableName() string { return "import_issues" }
