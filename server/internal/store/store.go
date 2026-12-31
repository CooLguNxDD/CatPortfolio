// Package store reads the layouts the owner published and keeps the ones visitors make. Both are plain
// folders: two mounted Cloud Storage buckets on Google Cloud, two local folders on a computer.
//
//	<content>/layouts/<id>.json        a published layout, bare or {"layout": ...}   (read only)
//	<content>/status/agent-status.json {"activity": {...}}                           (read only)
//	<visitor>/layouts/<id>.json        a layout made by a visitor's question
//	<visitor>/usage/<name>-<day>       how much of a daily limit is used
package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/jsonschema-go/jsonschema"

	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/limit"
)

var (
	ErrNotFound = errors.New("not found")
	ErrInvalid  = errors.New("not a valid layout")
	ErrFull     = errors.New("daily limit of saved views reached")
)

// idPattern is the site's rule (src/lib/jobId.ts). It also keeps a request inside the folder.
var idPattern = regexp.MustCompile(`^[a-z0-9_]{1,80}$`)

// ValidID reports whether an id can name a layout.
func ValidID(id string) bool { return idPattern.MatchString(id) }

type entry struct {
	body []byte
	err  error
	at   time.Time
}

type Store struct {
	content, visitor string
	cfg              config.Store
	schema           *jsonschema.Resolved
	saves            *limit.Daily
	now              func() time.Time

	mu    sync.Mutex
	cache map[string]entry
}

// New opens the store. An empty folder name turns that half off.
func New(cfg *config.Config, layoutSchema []byte, now func() time.Time) (*Store, error) {
	var schema jsonschema.Schema
	if err := json.Unmarshal(layoutSchema, &schema); err != nil {
		return nil, fmt.Errorf("layout schema: %w", err)
	}
	resolved, err := schema.Resolve(nil)
	if err != nil {
		return nil, fmt.Errorf("layout schema: %w", err)
	}
	s := &Store{
		content: cfg.ContentDir, visitor: cfg.VisitorDir, cfg: cfg.Store, schema: resolved,
		now: now, cache: map[string]entry{},
	}
	s.saves = limit.NewDaily("saves", cfg.Bake.DailyMax, s.Ledger(), now)
	return s, nil
}

// Ledger keeps daily counts in the visitor folder, or is nil without one.
func (s *Store) Ledger() limit.Ledger {
	if s.visitor == "" {
		return nil
	}
	return ledger{s}
}

type ledger struct{ *Store }

func (l ledger) Load(name, day string) (int, error) {
	body, err := l.read(l.visitor, "usage", name+"-"+day)
	if errors.Is(err, ErrNotFound) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	return strconv.Atoi(strings.TrimSpace(string(body)))
}

func (l ledger) Record(name, day string, used int) error {
	dir := filepath.Join(l.visitor, "usage")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, name+"-"+day), []byte(strconv.Itoa(used)), 0o644)
}

// Check validates a layout against the browser's schema.
func (s *Store) Check(layout any) error {
	if err := s.schema.Validate(layout); err != nil {
		return ErrInvalid
	}
	return nil
}

// Layout returns the stored JSON of a layout: the owner's copy first, then a visitor's.
func (s *Store) Layout(id string) ([]byte, error) {
	if !ValidID(id) {
		return nil, ErrNotFound
	}
	return s.cached("layout/"+id, func() ([]byte, error) {
		for _, root := range []string{s.content, s.visitor} {
			body, err := s.read(root, "layouts", id+".json")
			if errors.Is(err, ErrNotFound) {
				continue
			}
			if err != nil {
				return nil, err
			}
			return body, s.checkStored(body)
		}
		return nil, ErrNotFound
	})
}

func (s *Store) checkStored(body []byte) error {
	var value map[string]any
	if json.Unmarshal(body, &value) != nil {
		return ErrInvalid
	}
	if inner, ok := value["layout"].(map[string]any); ok {
		value = inner
	}
	return s.Check(value)
}

// Status returns the published job-agent status, or nil when there is none.
func (s *Store) Status() (json.RawMessage, error) {
	body, err := s.cached("status", func() ([]byte, error) { return s.read(s.content, "status", "agent-status.json") })
	if errors.Is(err, ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !json.Valid(body) {
		return nil, ErrInvalid
	}
	return body, nil
}

// Save keeps a visitor's layout.
func (s *Store) Save(_ context.Context, id string, layout map[string]any) error {
	if s.visitor == "" || !ValidID(id) {
		return ErrNotFound
	}
	body, err := json.Marshal(layout)
	if err != nil {
		return err
	}
	if err := s.checkStored(body); err != nil {
		return err
	}
	if !s.saves.Take() {
		return ErrFull
	}
	dir := filepath.Join(s.visitor, "layouts")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return errors.New("could not open the visitor folder")
	}
	// O_EXCL: a share id is never written twice. A bucket mount uploads the whole file on close.
	f, err := os.OpenFile(filepath.Join(dir, id+".json"), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return errors.New("could not create the saved view")
	}
	_, werr := f.Write(body)
	if err := errors.Join(werr, f.Close()); err != nil {
		return errors.New("could not write the saved view")
	}
	s.remember("layout/"+id, entry{body: body, at: s.now()})
	return nil
}

func (s *Store) read(root, folder, name string) ([]byte, error) {
	if root == "" {
		return nil, ErrNotFound
	}
	f, err := os.Open(filepath.Join(root, folder, name))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, errors.New("could not open a stored file")
	}
	defer f.Close()
	body, err := io.ReadAll(io.LimitReader(f, s.cfg.MaxLayoutBytes+1))
	if err != nil {
		return nil, errors.New("could not read a stored file")
	}
	if int64(len(body)) > s.cfg.MaxLayoutBytes {
		return nil, ErrInvalid
	}
	return body, nil
}

// cached remembers answers, misses included, so repeated requests do not reach the bucket.
func (s *Store) cached(key string, load func() ([]byte, error)) ([]byte, error) {
	s.mu.Lock()
	e, ok := s.cache[key]
	s.mu.Unlock()
	if ok && s.now().Sub(e.at) < time.Duration(s.cfg.CacheTTLS)*time.Second {
		return e.body, e.err
	}
	body, err := load()
	s.remember(key, entry{body: body, err: err, at: s.now()})
	return body, err
}

func (s *Store) remember(key string, e entry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.cache) >= s.cfg.CacheMax {
		clear(s.cache) // small and cheap to refill; no need for an eviction order
	}
	s.cache[key] = e
}
