package auth

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
)

// Public verification links carry 128 random bits. The database stores the SHA-256
// of the token for lookup and an AES-GCM ciphertext so the passport screen can
// show the QR code again. The key is derived from JWT_SECRET: rotating the secret
// makes existing links unreadable and they must be issued again.

const (
	publicTokenKeyLabel = "boviid-public-link-v1:"
	publicTokenAAD      = "boviid-public-link"
)

// NewPublicToken generates a random URL-safe token.
func NewPublicToken() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// HashPublicToken returns the hex SHA-256 used to look a token up.
func HashPublicToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// EncryptPublicToken seals the token; the nonce is prepended to the ciphertext.
func EncryptPublicToken(secret []byte, token string) ([]byte, error) {
	aead, err := publicTokenAEAD(secret)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	sealed := aead.Seal(nil, nonce, []byte(token), []byte(publicTokenAAD))
	return append(nonce, sealed...), nil
}

// DecryptPublicToken reverses EncryptPublicToken.
func DecryptPublicToken(secret, value []byte) (string, error) {
	aead, err := publicTokenAEAD(secret)
	if err != nil {
		return "", err
	}
	n := aead.NonceSize()
	if len(value) <= n {
		return "", errors.New("invalid encrypted public token")
	}
	plain, err := aead.Open(nil, value[:n], value[n:], []byte(publicTokenAAD))
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

func publicTokenAEAD(secret []byte) (cipher.AEAD, error) {
	key := sha256.Sum256([]byte(publicTokenKeyLabel + string(secret)))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}
