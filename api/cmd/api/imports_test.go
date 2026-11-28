package main

import "testing"

// The ML loader upserts the batch Go created; both must derive the same UUID
// (ml/boviid_ml/dbload.py: uid("batch", sha256)).
func TestImportBatchIDMatchesLoader(t *testing.T) {
	got := importBatchID("b158e3cda4f72cceafa2e156dacb2e693b0750795372cba6e1d848e024b7edbe")
	if got != "7e8f63a8-5f4d-593b-a330-53ec7f82ec76" {
		t.Fatal(got)
	}
}

func TestSheetTotals(t *testing.T) {
	totals := sheetTotals([]any{
		map[string]any{"rows": 10.0, "accepted": 6.0, "fixed": 2.0, "review": 2.0, "rejected": 0.0},
		map[string]any{"rows": 5.0, "accepted": 5.0},
	})
	if totals["rows"] != 15.0 || totals["accepted"] != 11.0 || totals["review"] != 2.0 {
		t.Fatal(totals)
	}
}
