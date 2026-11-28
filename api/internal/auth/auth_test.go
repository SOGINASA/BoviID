package auth

import (
	"strings"
	"testing"

	"github.com/golang-jwt/jwt/v5"
)

var secret = []byte(strings.Repeat("k", 32))

func TestRoleMatrix(t *testing.T) {
	if !Can(RoleVet, "vet:write") || Can(RoleOperator, "repro:read") || Can("ghost", "vet:read") {
		t.Fatal("unexpected permission result")
	}
	if !ValidRole(RoleAdmin) || ValidRole("root") {
		t.Fatal("unexpected role validity")
	}
}

func TestSessionTokenRoundTrip(t *testing.T) {
	token, err := NewSessionToken(secret, "u-1", RoleVet)
	if err != nil {
		t.Fatal(err)
	}
	claims, err := ParseSessionToken(secret, token)
	if err != nil || claims.UserID != "u-1" || claims.Role != RoleVet {
		t.Fatalf("claims %+v, err %v", claims, err)
	}
	if _, err := ParseSessionToken([]byte(strings.Repeat("x", 32)), token); err == nil {
		t.Fatal("token signed with another secret must be rejected")
	}
}

func TestSessionTokenRejectsOtherAlgorithms(t *testing.T) {
	claims := Claims{UserID: "u-1", RegisteredClaims: jwt.RegisteredClaims{
		Issuer: issuer, Audience: []string{audience},
	}}
	unsigned, _ := jwt.NewWithClaims(jwt.SigningMethodNone, claims).SignedString(jwt.UnsafeAllowNoneSignatureType)
	if _, err := ParseSessionToken(secret, unsigned); err == nil {
		t.Fatal("alg=none token must be rejected")
	}
}

func TestPublicTokenEncryptionRoundTrip(t *testing.T) {
	token, err := NewPublicToken()
	if err != nil || len(token) != 22 {
		t.Fatalf("token %q, err %v", token, err)
	}
	sealed, err := EncryptPublicToken(secret, token)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := DecryptPublicToken(secret, sealed); err != nil || got != token {
		t.Fatalf("got %q, err %v", got, err)
	}
	if _, err := DecryptPublicToken([]byte(strings.Repeat("x", 32)), sealed); err == nil {
		t.Fatal("decrypting with another secret must fail")
	}
	if HashPublicToken(token) == HashPublicToken(token+"x") || len(HashPublicToken(token)) != 64 {
		t.Fatal("unexpected token hash")
	}
}

func TestPasswordHash(t *testing.T) {
	hash, err := HashPassword("demo2026-long")
	if err != nil || !CheckPassword(hash, "demo2026-long") || CheckPassword(hash, "wrong") {
		t.Fatal("password check failed")
	}
}
