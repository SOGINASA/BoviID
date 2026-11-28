package handler

import (
	"net/http"
	"strings"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/http/middleware"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// demoLogins are the accounts created by `boviid-cli seed-users --demo`.
var demoLogins = []string{"zootech", "vet", "operator", "manager"}

func userDTO(u model.User) gin.H {
	return gin.H{
		"id":        u.ID,
		"login":     u.Login,
		"full_name": u.FullName,
		"role":      u.Role,
		"active":    u.Active,
	}
}

func (h *Handler) meDTO(u model.User) gin.H {
	return gin.H{
		"user":        userDTO(u),
		"permissions": auth.Permissions[u.Role],
		"as_of_date":  h.asOfDate,
	}
}

func (h *Handler) setSessionCookie(c *gin.Context, token string, maxAge int) {
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(auth.SessionCookie, token, maxAge, "/", "", h.cfg.CookieSecure, true)
}

func (h *Handler) login(c *gin.Context) {
	var in struct {
		Login    string `json:"login"`
		Password string `json:"password"`
	}
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Login) == "" || in.Password == "" {
		respond.Error(c, http.StatusUnprocessableEntity, "validation", "Введите логин и пароль")
		return
	}

	var u model.User
	err := h.db.Where("login = ? AND active = true", strings.TrimSpace(in.Login)).First(&u).Error
	if err != nil || !auth.CheckPassword(u.PasswordHash, in.Password) {
		respond.Error(c, http.StatusUnauthorized, "invalid_credentials", "Неверный логин или пароль")
		return
	}

	token, err := auth.NewSessionToken(h.cfg.JWTSecret, u.ID, u.Role)
	if err != nil {
		respond.Error(c, http.StatusInternalServerError, "internal", "Не удалось создать сессию")
		return
	}
	h.setSessionCookie(c, token, int(auth.SessionTTL.Seconds()))
	c.JSON(http.StatusOK, h.meDTO(u))
}

func (h *Handler) logout(c *gin.Context) {
	h.setSessionCookie(c, "", -1)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) me(c *gin.Context) {
	if u, ok := middleware.CurrentUser(c); ok {
		c.JSON(http.StatusOK, h.meDTO(u))
	}
}

// demoAccounts publishes demo logins for the hackathon sign-in page.
// It returns an empty list unless DEMO_MODE=true and DEMO_PASSWORD is set.
func (h *Handler) demoAccounts(c *gin.Context) {
	if !h.cfg.DemoAccountsEnabled() {
		c.JSON(http.StatusOK, []any{})
		return
	}
	var users []model.User
	h.db.Where("active = true AND login IN ?", demoLogins).Order("login").Find(&users)

	out := []gin.H{}
	for _, u := range users {
		out = append(out, gin.H{
			"login":     u.Login,
			"password":  h.cfg.DemoPassword,
			"full_name": u.FullName,
			"role":      u.Role,
		})
	}
	c.JSON(http.StatusOK, out)
}
