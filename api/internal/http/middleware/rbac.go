package middleware

import (
	"net/http"

	"github.com/boviid/boviid/api/internal/auth"
	"github.com/boviid/boviid/api/internal/http/respond"
	"github.com/gin-gonic/gin"
)

// Require lets the request through only if the user's role has the permission.
func Require(permission string) gin.HandlerFunc {
	return func(c *gin.Context) {
		user, ok := CurrentUser(c)
		if !ok {
			return
		}
		if !auth.Can(user.Role, permission) {
			respond.Error(c, http.StatusForbidden, "forbidden", "Недостаточно прав для этого действия")
			return
		}
		c.Next()
	}
}
