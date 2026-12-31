package limit

import (
	"errors"
	"testing"
	"time"
)

func TestClients(t *testing.T) {
	now := time.Unix(0, 0)
	c := NewClients(2, 60, 0, 2, func() time.Time { return now })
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

func TestClientsPerDay(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	c := NewClients(9, 60, 2, 9, func() time.Time { return now })
	for i, want := range []bool{true, true, false} {
		if got, wait := c.Take("a"); got != want || (!got && wait != 12*time.Hour) {
			t.Errorf("take %d: %v %v", i, got, wait)
		}
	}
	now = now.Add(12 * time.Hour)
	if ok, _ := c.Take("a"); !ok {
		t.Error("a new day starts over")
	}
}

func TestAFullTableKeepsSpentDays(t *testing.T) {
	now := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	c := NewClients(1, 60, 1, 1, func() time.Time { return now })
	c.Take("spent")
	now = now.Add(time.Minute) // its bucket is full again
	if ok, _ := c.Take("newcomer"); ok {
		t.Error("a newcomer pushed out a client that used up its day")
	}
	now = now.Add(24 * time.Hour)
	if ok, _ := c.Take("newcomer"); !ok {
		t.Error("yesterday's client still holds a place")
	}
}

type memory struct {
	used map[string]int
	err  error
}

func (m *memory) Load(name, day string) (int, error) { return m.used[name+day], m.err }
func (m *memory) Record(name, day string, used int) error {
	m.used[name+day] = used
	return m.err
}

func TestDailyOutlivesTheProcess(t *testing.T) {
	kept := &memory{used: map[string]int{}}
	if !NewDaily("model", 1, kept, time.Now).Take() {
		t.Fatal("first take")
	}
	if NewDaily("model", 1, kept, time.Now).Take() {
		t.Error("a restart must not start the count over")
	}
	if !NewDaily("saves", 1, kept, time.Now).Take() {
		t.Error("counts are separate")
	}
	kept.err = errors.New("bucket away")
	if NewDaily("other", 1, kept, time.Now).Take() {
		t.Error("an unreadable count must allow nothing")
	}
}

func TestDailyIsSharedByOverlappingInstances(t *testing.T) {
	kept := &memory{used: map[string]int{}}
	old, fresh := NewDaily("model", 3, kept, time.Now), NewDaily("model", 3, kept, time.Now)
	for i, take := range []bool{old.Take(), fresh.Take(), old.Take(), !fresh.Take(), !old.Take()} {
		if !take {
			t.Errorf("take %d", i)
		}
	}
}

func TestDaily(t *testing.T) {
	now := time.Date(2026, 1, 1, 23, 59, 0, 0, time.UTC)
	d := NewDaily("x", 1, nil, func() time.Time { return now })
	if !d.Take() || d.Take() {
		t.Error("one take a day")
	}
	now = now.Add(2 * time.Minute)
	if !d.Take() {
		t.Error("a new day starts over")
	}
}
