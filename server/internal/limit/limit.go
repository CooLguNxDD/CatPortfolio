// Package limit holds the two brakes: a token bucket per client and a count per day. Both live in memory,
// so they are exact while the service runs one instance (its default) and start over with it.
package limit

import (
	"math"
	"sync"
	"time"
)

type bucket struct {
	tokens float64
	seen   time.Time
}

// Clients is a token bucket per key.
type Clients struct {
	mu        sync.Mutex
	burst     float64
	perSecond float64
	max       int
	now       func() time.Time
	buckets   map[string]bucket
}

func NewClients(burst, perMinute float64, maxClients int, now func() time.Time) *Clients {
	return &Clients{burst: burst, perSecond: perMinute / 60, max: maxClients, now: now, buckets: map[string]bucket{}}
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
	allowed := b.tokens >= 1
	wait := time.Duration(0)
	if allowed {
		b.tokens--
	} else {
		wait = time.Duration(math.Ceil((1-b.tokens)/c.perSecond)) * time.Second
	}
	c.buckets[key] = b
	return allowed, wait
}

func (c *Clients) refilled(b bucket, now time.Time) float64 {
	return min(c.burst, b.tokens+now.Sub(b.seen).Seconds()*c.perSecond)
}

// sweep forgets clients whose bucket is full again: they are the same as new ones.
func (c *Clients) sweep(now time.Time) {
	for key, b := range c.buckets {
		if c.refilled(b, now) >= c.burst {
			delete(c.buckets, key)
		}
	}
}

// Daily allows max takes per UTC day.
type Daily struct {
	mu   sync.Mutex
	max  int
	now  func() time.Time
	day  string
	used int
}

func NewDaily(maxPerDay int, now func() time.Time) *Daily {
	return &Daily{max: maxPerDay, now: now}
}

func (d *Daily) Take() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	if today := d.now().UTC().Format(time.DateOnly); today != d.day {
		d.day, d.used = today, 0
	}
	if d.used >= d.max {
		return false
	}
	d.used++
	return true
}
