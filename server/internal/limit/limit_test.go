package limit

import (
	"testing"
	"time"
)

func TestClients(t *testing.T) {
	now := time.Unix(0, 0)
	c := NewClients(2, 60, 2, func() time.Time { return now })
	for i, step := range []struct {
		key     string
		advance time.Duration
		want    bool
	}{
		{"a", 0, true}, {"a", 0, true}, {"a", 0, false}, // burst spent
		{"b", 0, true},           // another client is separate
		{"c", 0, false},          // table full of active clients
		{"a", time.Second, true}, // one token a second comes back
		{"a", 0, false},
		{"c", time.Minute, true}, // idle clients made room
	} {
		now = now.Add(step.advance)
		if got, wait := c.Take(step.key); got != step.want || (!got && wait <= 0) {
			t.Errorf("step %d: %v %v", i, got, wait)
		}
	}
}

func TestDaily(t *testing.T) {
	now := time.Date(2026, 1, 1, 23, 59, 0, 0, time.UTC)
	d := NewDaily(1, func() time.Time { return now })
	if !d.Take() || d.Take() {
		t.Error("one take a day")
	}
	now = now.Add(2 * time.Minute)
	if !d.Take() {
		t.Error("a new day starts over")
	}
}
