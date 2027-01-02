// Package limit holds the two brakes: a budget per client, in memory, and a count per day for everyone,
// kept in a Ledger so it survives a restart. The first is per instance. The second reads the ledger before every
// take, so instances that overlap (a deploy) share it; only takes at the same moment can pass it, by one each.
package limit

import (
	"math"
	"sync"
	"time"
)

type bucket struct {
	tokens float64
	seen   time.Time
	day    string
	used   int
}

// Clients is a token bucket per key, with an optional total per UTC day.
type Clients struct {
	mu        sync.Mutex
	burst     float64
	perSecond float64
	perDay    int // 0: no daily total
	max       int
	now       func() time.Time
	buckets   map[string]bucket
}

func NewClients(burst, perMinute float64, perDay, maxClients int, now func() time.Time) *Clients {
	return &Clients{burst: burst, perSecond: perMinute / 60, perDay: perDay, max: maxClients, now: now, buckets: map[string]bucket{}}
}

// Take spends one token. When there is none it returns how long until the next.
func (c *Clients) Take(key string) (bool, time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.now()
	b, ok := c.buckets[key]
	if !ok {
		if len(c.buckets) >= c.max {
			c.sweep(now)
		}
		if len(c.buckets) >= c.max { // still full of active clients: hold new ones rather than grow
			return false, time.Minute
		}
		b = bucket{tokens: c.burst, seen: now}
	}
	b.tokens = c.refilled(b, now)
	b.seen = now
	if today := now.UTC().Format(time.DateOnly); today != b.day {
		b.day, b.used = today, 0
	}
	if c.perDay > 0 && b.used >= c.perDay {
		c.buckets[key] = b
		return false, now.UTC().Truncate(24 * time.Hour).Add(24 * time.Hour).Sub(now)
	}
	allowed := b.tokens >= 1
	wait := time.Duration(0)
	if allowed {
		b.tokens--
		b.used++
	} else {
		wait = time.Duration(math.Ceil((1-b.tokens)/c.perSecond)) * time.Second
	}
	c.buckets[key] = b
	return allowed, wait
}

func (c *Clients) refilled(b bucket, now time.Time) float64 {
	return min(c.burst, b.tokens+now.Sub(b.seen).Seconds()*c.perSecond)
}

// sweep forgets clients whose bucket is full again, except those that used up their day. A client part way
// through its day does get a fresh one: keeping them all would let one caller with many addresses fill the
// table and shut everybody else out.
func (c *Clients) sweep(now time.Time) {
	today := now.UTC().Format(time.DateOnly)
	for key, b := range c.buckets {
		spent := c.perDay > 0 && b.day == today && b.used >= c.perDay
		if !spent && c.refilled(b, now) >= c.burst {
			delete(c.buckets, key)
		}
	}
}

// Ledger keeps a day's count outside the process.
type Ledger interface {
	Load(name, day string) (int, error)
	Record(name, day string, used int) error
}

// Daily allows max takes per UTC day.
type Daily struct {
	mu     sync.Mutex
	name   string
	max    int
	ledger Ledger // nil: memory only, for a run without storage
	now    func() time.Time
	day    string
	used   int
}

func NewDaily(name string, maxPerDay int, ledger Ledger, now func() time.Time) *Daily {
	return &Daily{name: name, max: maxPerDay, ledger: ledger, now: now}
}

// Take spends one. A count that cannot be read or written allows nothing: the limit guards a bill.
func (d *Daily) Take() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	if today := d.now().UTC().Format(time.DateOnly); today != d.day {
		d.day, d.used = today, 0
	}
	if d.used >= d.max { // spent: no need to ask the storage
		return false
	}
	if d.ledger != nil {
		kept, err := d.ledger.Load(d.name, d.day)
		if err != nil {
			return false
		}
		d.used = max(d.used, kept)
	}
	if d.used >= d.max {
		return false
	}
	if d.ledger != nil && d.ledger.Record(d.name, d.day, d.used+1) != nil {
		return false
	}
	d.used++
	return true
}
