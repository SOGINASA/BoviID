package middleware

import (
	"net/http"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const userKey = "user"

// Auth loads the active user from the session cookie or responds 401.
func Auth(db *gorm.DB, secret []byte) gin.HandlerFunc {
	return func(c *gin.Context) {
		raw, err := c.Cookie(auth.SessionCookie)
		if err != nil || raw == "" {
			respond.Error(c, http.StatusUnauthorized, "unauthorized", "Войдите в систему")
			return
		}
		claims, err := auth.ParseSessionToken(secret, raw)
		if err != nil {
			respond.Error(c, http.StatusUnauthorized, "unauthorized",
				"Сессия недействительна. Войдите снова")
			return
		}
		var user model.User
		if err := db.Where("id = ? AND active = true", claims.UserID).First(&user).Error; err != nil {
			respond.Error(c, http.StatusUnauthorized, "unauthorized", "Войдите в систему")
			return
		}
		SetUser(c, user)
		c.Next()
	}
}

// SetUser stores the authenticated user in the request context.
func SetUser(c *gin.Context, user model.User) {
	c.Set(userKey, user)
}

// CurrentUser returns the authenticated user, responding 401 when there is none.
func CurrentUser(c *gin.Context) (model.User, bool) {
	v, ok := c.Get(userKey)
	if !ok {
		respond.Error(c, http.StatusUnauthorized, "unauthorized", "Войдите в систему")
		return model.User{}, false
	}
	user, ok := v.(model.User)
	return user, ok
}
