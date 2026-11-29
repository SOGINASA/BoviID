package handler

import "testing"

func TestClientID(t *testing.T) {
	cases := []struct {
		in   any
		want string
		ok   bool
	}{
		{"0F8FAD5B-D9CB-469F-A165-70867728950E", "0f8fad5b-d9cb-469f-a165-70867728950e", true},
		{" 0f8fad5b-d9cb-469f-a165-70867728950e ", "0f8fad5b-d9cb-469f-a165-70867728950e", true},
		{"not-a-uuid", "", false},
		{"", "", false},
		{nil, "", false},
		{42, "", false},
	}
	for _, c := range cases {
		got, ok := clientID(c.in)
		if got != c.want || ok != c.ok {
			t.Errorf("clientID(%v) = %q, %v; want %q, %v", c.in, got, ok, c.want, c.ok)
		}
	}
}
