package handler

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/boviid/boviid/api/internal/model"
	"github.com/gin-gonic/gin"
)

// Helpers for reading loosely typed JSON payloads and shaping response values.

func eventPayload(e model.Event) map[string]any {
	out := map[string]any{}
	_ = json.Unmarshal(e.Payload, &out)
	return out
}

// sourceDTO points to the Excel sheet and row an imported event came from.
func sourceDTO(e model.Event) any {
	// Workbook imports carry a batch; records from the document intake carry only the file and line.
	if e.SourceSheet == nil || e.SourceRow == nil || *e.SourceSheet == "" {
		return nil
	}
	return gin.H{"sheet": *e.SourceSheet, "row": *e.SourceRow}
}

func formatDate(t time.Time) string {
	return t.Format(time.DateOnly)
}

func asDate(t *time.Time) any {
	if t == nil {
		return nil
	}
	return formatDate(*t)
}

// parseDate reads a YYYY-MM-DD payload value.
func parseDate(v any) *time.Time {
	if v == nil {
		return nil
	}
	t, err := time.Parse(time.DateOnly, fmt.Sprint(v))
	if err != nil {
		return nil
	}
	return &t
}

// daysBetween returns whole days from `from` to `to`.
func daysBetween(from, to time.Time) int {
	return int(to.Sub(from).Hours() / 24)
}

func nilIfEmpty(v string) any {
	if v == "" {
		return nil
	}
	return v
}

func nilIfZero(n float64) any {
	if n == 0 {
		return nil
	}
	return n
}

func coalesce(v, fallback string) string {
	if v == "" {
		return fallback
	}
	return v
}

func coalesceJSON(v, fallback any) any {
	if v == nil {
		return fallback
	}
	return v
}

// number converts a JSON value (number or "12,5"-style string) to float64.
func number(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		return x, true
	case int:
		return float64(x), true
	case json.Number:
		n, err := x.Float64()
		return n, err == nil
	case string:
		n, err := strconv.ParseFloat(strings.ReplaceAll(x, ",", "."), 64)
		return n, err == nil
	}
	return 0, false
}

func intValue(v any) int {
	n, _ := number(v)
	return int(n)
}

func stringValue(v any) string {
	if v == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprint(v))
}

// arrayValue returns the object elements of a JSON array.
func arrayValue(v any) []map[string]any {
	items, ok := v.([]any)
	if !ok {
		return nil
	}
	out := make([]map[string]any, 0, len(items))
	for _, item := range items {
		if m, ok := item.(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}
