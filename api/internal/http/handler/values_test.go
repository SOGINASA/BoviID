package handler

import (
	"encoding/json"
	"testing"
	"time"
)

func TestNumberAcceptsJSONAndCommaDecimals(t *testing.T) {
	cases := []struct {
		in   any
		want float64
		ok   bool
	}{
		{12.5, 12.5, true},
		{3, 3, true},
		{json.Number("7.25"), 7.25, true},
		{"18,4", 18.4, true},
		{"нет", 0, false},
		{nil, 0, false},
	}
	for _, tc := range cases {
		got, ok := number(tc.in)
		if got != tc.want || ok != tc.ok {
			t.Errorf("number(%v) = %v, %v; want %v, %v", tc.in, got, ok, tc.want, tc.ok)
		}
	}
}

func TestTreatmentPeriodAddsCourseAndWithdrawal(t *testing.T) {
	date := time.Date(2025, 10, 1, 0, 0, 0, 0, time.UTC)
	courseEnd, milkOK := treatmentPeriod(date, map[string]any{"course_days": 3.0, "milk_withdrawal_days": "5"})
	if formatDate(courseEnd) != "2025-10-04" || formatDate(milkOK) != "2025-10-09" {
		t.Fatalf("got course end %s, milk ok %s", formatDate(courseEnd), formatDate(milkOK))
	}
}

func TestDaysBetweenCountsForward(t *testing.T) {
	today := time.Date(2025, 10, 31, 0, 0, 0, 0, time.UTC)
	if got := daysBetween(today, today.AddDate(0, 0, 4)); got != 4 {
		t.Fatalf("days left = %d, want 4", got)
	}
	if got := daysBetween(today.AddDate(0, 0, -35), today); got != 35 {
		t.Fatalf("days since = %d, want 35", got)
	}
}

func TestNormalizeINZH(t *testing.T) {
	cases := map[string]string{
		"kzt 123 456 789": "KZT123456789",
		"T123456789":      "KZT123456789",
		" KZT000000001 ":  "KZT000000001",
	}
	for in, want := range cases {
		if got := normalizeINZH(in); got != want || !inzhPattern.MatchString(got) {
			t.Errorf("normalizeINZH(%q) = %q, want %q", in, got, want)
		}
	}
}
