// Package respond writes API error responses in the shared {code, message, details} shape.
package respond

import "github.com/gin-gonic/gin"

// Error aborts the request with a JSON error body.
// details maps form field names to messages shown next to the field.
func Error(c *gin.Context, status int, code, message string, details ...map[string]string) {
	body := gin.H{"code": code, "message": message}
	if len(details) > 0 && len(details[0]) > 0 {
		body["details"] = details[0]
	}
	c.AbortWithStatusJSON(status, body)
}

// Field is a shorthand for a single-field details map.
func Field(name, message string) map[string]string {
	return map[string]string{name: message}
}
