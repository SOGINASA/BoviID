package model

import (
	"time"

	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// Event is the common envelope for every dated fact about an animal.
// Domain fields live in Payload; import provenance lives in BatchID, SourceSheet and SourceRow.
type Event struct {
	ID              string    `gorm:"primaryKey;type:uuid"`
	AnimalID        string    `gorm:"type:uuid;index"`
	Type            string    `gorm:"index"`
	EventDate       time.Time `gorm:"index"`
	CreatedAt       time.Time
	CreatedBy       string `gorm:"type:uuid"`
	Source          string
	BatchID         *string `gorm:"column:import_batch_id;type:uuid"`
	SourceSheet     *string
	SourceRow       *int
	Raw             datatypes.JSON
	Payload         datatypes.JSON
	MatchConfidence string
	DeletedAt       gorm.DeletedAt `gorm:"index"`
}

func (Event) TableName() string { return "animal_events" }

// Event types accepted by the API.
const (
	EventInsemination   = "insemination"
	EventPregnancyCheck = "pregnancy_check"
	EventCalving        = "calving"
	EventMilkTest       = "milk_test"
	EventTreatment      = "treatment"
	EventVetProcedure   = "vet_procedure"
	EventMovement       = "movement"
	EventDisposal       = "disposal"
)
