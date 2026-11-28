package auth

import (
	"errors"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	// SessionCookie is the HttpOnly cookie that carries the session JWT.
	SessionCookie = "boviid_sid"
	// SessionTTL is how long a session stays valid.
	SessionTTL = 12 * time.Hour

	issuer   = "boviid"
	audience = "boviid-web"
)

// Claims is the JWT payload of a session.
type Claims struct {
	UserID string `json:"uid"`
	Role   string `json:"role"`
	jwt.RegisteredClaims
}

// NewSessionToken signs an HS256 session token for the user.
func NewSessionToken(secret []byte, userID, role string) (string, error) {
	now := time.Now()
	claims := Claims{
		UserID: userID,
		Role:   role,
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer:    issuer,
			Audience:  []string{audience},
			Subject:   userID,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(SessionTTL)),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(secret)
}

// ParseSessionToken validates signature, algorithm, issuer, audience and expiry.
func ParseSessionToken(secret []byte, raw string) (*Claims, error) {
	claims := &Claims{}
	keyFunc := func(t *jwt.Token) (any, error) {
		if t.Method.Alg() != jwt.SigningMethodHS256.Alg() {
			return nil, errors.New("invalid signing algorithm")
		}
		return secret, nil
	}
	token, err := jwt.ParseWithClaims(raw, claims, keyFunc,
		jwt.WithIssuer(issuer), jwt.WithAudience(audience))
	if err != nil {
		return nil, err
	}
	if !token.Valid {
		return nil, errors.New("invalid token")
	}
	return claims, nil
}
