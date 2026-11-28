// Package mlclient owns the versioned HTTP contract with the internal rules service.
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
	"strings"
	"time"
)

const ContractVersion = 1
const MaxBody = 16 << 20

type Animal struct {
	ID        string   `json:"id"`
	ReviewIDs []string `json:"review_ids,omitempty"`
}
type Event struct {
	ID             string          `json:"id"`
	AnimalID       string          `json:"animal_id"`
	Type           string          `json:"type"`
	EventDate      string          `json:"event_date"`
	Payload        json.RawMessage `json:"payload"`
	ReviewRequired bool            `json:"review_required"`
}
type Snapshot struct {
	ContractVersion int      `json:"contract_version"`
	AsOf            string   `json:"as_of"`
	Animals         []Animal `json:"animals"`
	Events          []Event  `json:"events"`
}
type Signal struct {
	AnimalID          string         `json:"animal_id"`
	Rule              string         `json:"rule"`
	State             string         `json:"state"`
	AsOf              string         `json:"as_of"`
	ReasonCodes       []string       `json:"reason_codes"`
	EvidenceIDs       []string       `json:"evidence_ids"`
	Details           map[string]any `json:"details"`
	RequiresAttention bool           `json:"requires_attention"`
}
type Result struct {
	ContractVersion        int              `json:"contract_version"`
	SignalsVersion         string           `json:"signals_version"`
	WorkflowVersion        string           `json:"workflow_version"`
	AsOf                   string           `json:"as_of"`
	PolicySource           string           `json:"policy_source"`
	Policies               map[string]any   `json:"policies"`
	AvailabilityAssumption string           `json:"availability_assumption"`
	Signals                []Signal         `json:"signals"`
	TaskProposals          []map[string]any `json:"task_proposals"`
	TasksPersisted         bool             `json:"tasks_persisted"`
	InputReview            []map[string]any `json:"input_review"`
	CalendarState          string           `json:"calendar_state"`
	MilkState              string           `json:"milk_state"`
}

type Client struct {
	base, endpoint, token string
	http                  *http.Client
}

func New(baseURL, token string) (*Client, error) {
	u, err := url.Parse(baseURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("invalid ML_SERVICE_URL")
	}
	if len(token) < 32 {
		return nil, errors.New("ML_SERVICE_TOKEN requires at least 32 characters")
	}
	base := strings.TrimRight(baseURL, "/")
	return &Client{base, base + "/v1/evaluate", token,
		&http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}

func (c *Client) Evaluate(ctx context.Context, snapshot Snapshot) (*Result, error) {
	body, err := json.Marshal(snapshot)
	if err != nil {
		return nil, fmt.Errorf("encode rules snapshot: %w", err)
	}
	if len(body) > MaxBody {
		return nil, errors.New("rules snapshot exceeds size limit")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.token)
	res, err := c.http.Do(req)
	if err != nil {
		return nil, errors.New("rules service unavailable")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("rules service status %d", res.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, MaxBody+1))
	if err != nil || len(raw) > MaxBody {
		return nil, errors.New("invalid rules response size")
	}
	var result Result
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, errors.New("invalid rules response JSON")
	}
	if err := validateResult(snapshot, &result); err != nil {
		return nil, err
	}
	return &result, nil
}

func validateResult(snapshot Snapshot, result *Result) error {
	if result.ContractVersion != ContractVersion || result.AsOf != snapshot.AsOf || result.SignalsVersion == "" || result.WorkflowVersion == "" || result.TasksPersisted {
		return errors.New("incompatible rules response")
	}
	animals := map[string]bool{}
	evidence := map[string]string{}
	for _, a := range snapshot.Animals {
		animals[a.ID] = true
		for _, id := range a.ReviewIDs {
			evidence[id] = a.ID
		}
	}
	for _, e := range snapshot.Events {
		evidence[e.ID] = e.AnimalID
	}
	seen := map[string]bool{}
	for _, s := range result.Signals {
		validRule := s.Rule == "high_scc" || s.Rule == "pregnancy_check" || s.Rule == "repeat_breeders" || s.Rule == "expected_calving"
		validState := s.State == "attention" || s.State == "review_required" || s.State == "insufficient_data" || s.State == "no_signal"
		key := s.AnimalID + "/" + s.Rule
		if !animals[s.AnimalID] || !validRule || !validState || s.AsOf != snapshot.AsOf || seen[key] || s.RequiresAttention != (s.State == "attention" || s.State == "review_required") || len(s.ReasonCodes) == 0 {
			return errors.New("invalid rules signal")
		}
		seen[key] = true
		if s.RequiresAttention && len(s.EvidenceIDs) == 0 {
			return errors.New("signal evidence missing")
		}
		for _, id := range s.EvidenceIDs {
			if evidence[id] != s.AnimalID {
				return errors.New("unknown signal evidence")
			}
		}
	}
	if len(seen) != 4*len(animals) {
		return errors.New("incomplete rules response")
	}
	for _, task := range result.TaskProposals {
		id, _ := task["animal_id"].(string)
		kind, _ := task["kind"].(string)
		if !animals[id] || (kind != "data_review" && kind != "high_scc" && kind != "pregnancy_check" && kind != "repeat_breeders" && kind != "expected_calving") {
			return errors.New("invalid task proposal")
		}
	}
	return nil
}
