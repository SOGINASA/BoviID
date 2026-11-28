package handler

import (
	"net/http"

	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

var disposalReasons = []string{
	"продажа", "продажа на племя", "выбраковка", "вынужденная выбраковка", "гибель", "другое",
}

// dictionaries returns every catalogue the entry forms need in one response.
func (h *Handler) dictionaries(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"groups":           h.groupsDict(),
		"bulls":            h.bullsDict(),
		"diagnoses":        h.diagnosesDict(),
		"drugs":            h.drugsDict(),
		"procedures":       h.proceduresDict(),
		"technicians":      h.staffNames("technician"),
		"vets":             h.staffNames("vet"),
		"disposal_reasons": disposalReasons,
		"breeds":           h.breedNames(),
	})
}

func (h *Handler) groupsDict() []gin.H {
	var groups []model.Group
	h.db.Order("sort, name").Find(&groups)
	out := []gin.H{}
	for _, g := range groups {
		out = append(out, gin.H{"id": g.ID, "name": g.Name, "kind": g.Kind})
	}
	return out
}

func (h *Handler) bullsDict() []gin.H {
	var bulls []struct {
		ID       string
		Code     string
		Name     string
		Breed    string
		Supplier *string
		Country  *string
	}
	h.db.Raw(`SELECT b.id, b.code, b.name, coalesce(br.name, '') breed, b.supplier, b.country
		FROM bulls b LEFT JOIN breeds br ON br.id = b.breed_id
		ORDER BY b.name`).Scan(&bulls)
	out := []gin.H{}
	for _, b := range bulls {
		out = append(out, gin.H{
			"id":       b.ID,
			"code":     b.Code,
			"name":     b.Name,
			"breed":    b.Breed,
			"supplier": b.Supplier,
			"country":  b.Country,
		})
	}
	return out
}

func (h *Handler) diagnosesDict() []gin.H {
	var diagnoses []struct {
		Name     string
		Category string
	}
	h.db.Table("diagnoses").Select("name, category").Order("name").Scan(&diagnoses)
	out := []gin.H{}
	for _, d := range diagnoses {
		out = append(out, gin.H{"name": d.Name, "category": d.Category})
	}
	return out
}

func (h *Handler) drugsDict() []gin.H {
	var drugs []struct {
		Name       string
		CourseDays int
		Withdrawal int
		Route      *string
		Dose       *string
	}
	h.db.Table("drugs").
		Select(`name, default_course_days course_days, default_milk_withdrawal_days withdrawal,
			default_route route, default_dose dose`).
		Order("name").
		Scan(&drugs)
	out := []gin.H{}
	for _, d := range drugs {
		out = append(out, gin.H{
			"name":                 d.Name,
			"course_days":          d.CourseDays,
			"milk_withdrawal_days": d.Withdrawal,
			"route":                d.Route,
			"dose":                 d.Dose,
		})
	}
	return out
}

func (h *Handler) proceduresDict() []gin.H {
	var procedures []struct {
		Name    string
		Kind    string
		Product string
	}
	h.db.Table("procedure_types").
		Select("name, kind, coalesce(default_product, '') product").
		Order("name").
		Scan(&procedures)
	out := []gin.H{}
	for _, p := range procedures {
		out = append(out, gin.H{"name": p.Name, "kind": p.Kind, "product": p.Product})
	}
	return out
}

func (h *Handler) staffNames(role string) []string {
	var names []string
	h.db.Table("staff").Where("role = ?", role).Order("name").Pluck("name", &names)
	return names
}

func (h *Handler) breedNames() []string {
	names := []string{}
	h.db.Table("breeds").Order("name").Pluck("name", &names)
	return names
}
