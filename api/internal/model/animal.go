package model

import "time"

// Animal is the stable record of one head of cattle.
type Animal struct {
	ID            string     `gorm:"primaryKey;type:uuid" json:"id"`
	Sex           string     `json:"sex"`
	BirthDate     *time.Time `json:"birth_date"`
	BreedID       *string    `json:"-"`
	Name          *string    `json:"name"`
	Origin        string     `json:"origin"`
	OriginCountry *string    `json:"origin_country"`
	ForeignID     *string    `json:"foreign_id"`
	ArrivalDate   *time.Time `json:"arrival_date"`
	DamID         *string    `json:"dam_id"`
	SireBullID    *string    `json:"sire_bull_id"`
	Status        string     `json:"status"`
	CreatedFrom   string     `json:"created_from"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
}

func (Animal) TableName() string { return "animals" }

// Identifier is an inventory number or INZH valid for a date interval.
type Identifier struct {
	ID        string `gorm:"primaryKey;type:uuid"`
	AnimalID  string `gorm:"type:uuid;index"`
	Kind      string
	Value     string
	ValidFrom *time.Time
	ValidTo   *time.Time
	Note      *string
}

func (Identifier) TableName() string { return "animal_identifiers" }

// AnimalState is the denormalised current state used by lists and the passport.
type AnimalState struct {
	AnimalID                string `gorm:"primaryKey;type:uuid"`
	GroupID                 *string
	Phys                    string
	LactationNo             int
	DIM                     *int
	ReproDays               *int
	LastMilkKG              *float64
	TreatmentUntil          *time.Time
	MilkWithholdUntil       *time.Time
	MilkWithholdDrug        *string
	MilkWithholdDiagnosis   *string
	MilkWithholdTreatmentID *string
	OnTreatment             bool
	UpdatedAt               time.Time
}

func (AnimalState) TableName() string { return "animal_state" }
