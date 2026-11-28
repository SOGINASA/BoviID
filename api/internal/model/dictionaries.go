package model

// Group is a production group of the herd (dairy 1, dry cows, calves and so on).
type Group struct {
	ID   string `gorm:"primaryKey;type:uuid"`
	Name string
	Kind string
	Sort int
}

func (Group) TableName() string { return "groups" }
