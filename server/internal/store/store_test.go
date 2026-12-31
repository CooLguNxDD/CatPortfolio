package store

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/CooLguNxDD/CatPortfolio/server/contract"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
)

func open(t *testing.T, saves int) (*Store, map[string]any) {
	t.Helper()
	cfg, err := config.Load(func(string) string { return "" })
	if err != nil {
		t.Fatal(err)
	}
	cfg.ContentDir, cfg.VisitorDir, cfg.Bake.DailyMax = t.TempDir(), t.TempDir(), saves
	s, err := New(cfg, contract.LayoutSchema, time.Now)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile("../../../src/content/layout.json")
	if err != nil {
		t.Fatal(err)
	}
	var layout map[string]any
	if err := json.Unmarshal(raw, &layout); err != nil {
		t.Fatal(err)
	}
	return s, layout
}

func put(t *testing.T, root, folder, name, body string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Join(root, folder), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, folder, name), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestLayout(t *testing.T) {
	s, layout := open(t, 1)
	good, err := json.Marshal(layout)
	if err != nil {
		t.Fatal(err)
	}
	put(t, s.content, "layouts", "bare.json", string(good))
	put(t, s.content, "layouts", "wrapped.json", `{"audience":"recruiter","layout":`+string(good)+`}`)
	put(t, s.content, "layouts", "broken.json", `{"version":1`)
	put(t, s.content, "layouts", "wrong_block.json", `{"version":1,"meta":{"generatedAt":"x"},"blocks":[{"type":"script","id":"a","props":{}}]}`)
	put(t, s.content, "layouts", "extra_key.json", `{"version":1,"meta":{"generatedAt":"x","later":1},"blocks":[]}`)
	put(t, s.content, "", "secret.json", string(good))
	for id, want := range map[string]error{
		"bare": nil, "wrapped": nil, "extra_key": nil, "broken": ErrInvalid, "wrong_block": ErrInvalid,
		"missing": ErrNotFound, "../secret": ErrNotFound, "": ErrNotFound,
	} {
		if _, err := s.Layout(id); !errors.Is(err, want) || (want == nil && err != nil) {
			t.Errorf("%q: got %v, want %v", id, err, want)
		}
	}
}

func TestSave(t *testing.T) {
	s, layout := open(t, 1)
	ctx := context.Background()
	if _, err := s.Layout("acme_x"); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if err := s.Save(ctx, "acme_x", layout); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Layout("acme_x"); err != nil { // the remembered miss must not hide it
		t.Error(err)
	}
	for name, err := range map[string]error{
		"over the daily limit": s.Save(ctx, "acme_y", layout),
		"bad id":               s.Save(ctx, "../x", layout),
		"bad layout":           s.Save(ctx, "acme_z", map[string]any{"version": 2}),
	} {
		if err == nil {
			t.Errorf("%s was saved", name)
		}
	}
}

func TestLedger(t *testing.T) {
	s, _ := open(t, 1)
	l := s.Ledger()
	if n, err := l.Load("model", "2026-01-01"); n != 0 || err != nil {
		t.Errorf("new day: %d %v", n, err)
	}
	if err := l.Record("model", "2026-01-01", 7); err != nil {
		t.Fatal(err)
	}
	if n, err := l.Load("model", "2026-01-01"); n != 7 || err != nil {
		t.Errorf("kept: %d %v", n, err)
	}
	s.visitor = ""
	if s.Ledger() != nil {
		t.Error("no folder, no ledger")
	}
}

func TestStatus(t *testing.T) {
	s, _ := open(t, 0)
	if raw, err := s.Status(); raw != nil || err != nil {
		t.Errorf("no file: %s %v", raw, err)
	}
	s, _ = open(t, 0)
	put(t, s.content, "status", "agent-status.json", `{"activity":`)
	if _, err := s.Status(); !errors.Is(err, ErrInvalid) {
		t.Errorf("broken file: %v", err)
	}
}
