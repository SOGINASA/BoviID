package mlclient

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
)

// ImportError carries the service's Russian message (e.g. «В базе уже есть животные»).
type ImportError struct {
	Status  int
	Code    string
	Message string
}

func (e *ImportError) Error() string {
	return fmt.Sprintf("import %d %s: %s", e.Status, e.Code, e.Message)
}

// ImportWorkbook sends the uploaded .xlsx to the ML service, which cleans it and loads it
// into PostgreSQL in one transaction. It can take minutes, so it has its own timeout.
func (c *Client) ImportWorkbook(ctx context.Context, fileName string, data []byte) (map[string]any, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/v1/import", bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("X-File-Name", url.PathEscape(fileName))
	req.Header.Set("Authorization", "Bearer "+c.token)
	client := &http.Client{Timeout: 20 * time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return nil, errors.New("ML service unavailable")
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	var body map[string]any
	_ = json.Unmarshal(raw, &body)
	if res.StatusCode != http.StatusOK {
		e := &ImportError{Status: res.StatusCode, Message: "Не удалось обработать файл"}
		if code, ok := body["code"].(string); ok {
			e.Code = code
		}
		if msg, ok := body["message"].(string); ok && msg != "" {
			e.Message = msg
		}
		return nil, e
	}
	return body, nil
}
