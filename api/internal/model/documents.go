package model

import (
	"time"

	"gorm.io/datatypes"
)

// DocBatch is a draft set of documents a person brings in at once: spreadsheets, Word files,
// text notes, CSV exports, photos of paper journals. Files can be added and removed until the
// rows are applied.
type DocBatch struct {
	ID        string `gorm:"primaryKey;type:uuid"`
	Title     string
	CreatedBy string `gorm:"type:uuid"`
	CreatedAt time.Time
	UpdatedAt time.Time
}

func (DocBatch) TableName() string { return "doc_batches" }

// DocFile is one uploaded document. Data keeps the original bytes (photos are shown next to
// the rows typed from them).
type DocFile struct {
	ID         string `gorm:"primaryKey;type:uuid"`
	BatchID    string `gorm:"type:uuid"`
	Name       string
	Kind       string
	MIME       string `gorm:"column:mime"`
	SizeBytes  int
	SHA256     string `gorm:"column:sha256"`
	Data       []byte
	Note       *string
	UploadedBy string `gorm:"type:uuid"`
	UploadedAt time.Time
}

func (DocFile) TableName() string { return "doc_files" }

// DocRow is one draft record read from a file or typed in from a photo.
// Status: ready (passes every check), check (needs a person), skipped, applied.
type DocRow struct {
	ID          string `gorm:"primaryKey;type:uuid"`
	BatchID     string `gorm:"type:uuid"`
	FileID      string `gorm:"type:uuid"`
	Seq         int
	Ref         string
	SourceLabel string
	Line        int
	Quote       string
	EventType   *string
	AnimalRef   string
	AnimalID    *string `gorm:"type:uuid"`
	EventDate   *time.Time
	Fields      datatypes.JSON
	Status      string
	Problem     *string
	EventID     *string `gorm:"type:uuid"`
	AppliedAt   *time.Time
	UpdatedAt   time.Time
}

func (DocRow) TableName() string { return "doc_rows" }
