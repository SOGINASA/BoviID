package model

import (
	"time"

	"gorm.io/datatypes"
)

// Prediction is one stored model output (table predictions). Rows are recomputed for the
// current business date after an import, after an animal's events change and nightly.
type Prediction struct {
	ID           string `gorm:"primaryKey;type:uuid"`
	AnimalID     string `gorm:"type:uuid"`
	Model        string
	ModelVersion string
	TargetRef    *string
	Score        float64
	Factors      datatypes.JSON
	ComputedAt   time.Time
	HerdAvg      *float64
	AsOf         *time.Time
}

func (Prediction) TableName() string { return "predictions" }
