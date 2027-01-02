// Command server is CatPortfolio's standalone backend: the site, its public API and its chat in one
// process. Settings are declared in config/default.json; see README.md.
package main

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/CooLguNxDD/CatPortfolio/server/content"
	"github.com/CooLguNxDD/CatPortfolio/server/contract"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/ask"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/httpapi"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/inventory"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/llm"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/store"
)

func main() {
	// "severity" is the name Cloud Logging reads the level from.
	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{ReplaceAttr: func(_ []string, a slog.Attr) slog.Attr {
		if a.Key == slog.LevelKey {
			a.Key = "severity"
		}
		return a
	}}))
	if err := run(log); err != nil {
		log.Error("server stopped", "error", err.Error())
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	inv, err := loadInventory(log, cfg.SiteDir)
	if err != nil {
		return err
	}
	stored, err := store.New(cfg, contract.LayoutSchema, time.Now)
	if err != nil {
		return err
	}
	deps := ask.Deps{Config: cfg, Inventory: inv, Now: time.Now, NewID: newID}
	if cfg.VisitorDir != "" {
		deps.Saver = stored
	}
	if cfg.LLM.Active != config.LLMOff {
		model, err := llm.New(cfg, inv, stored.Ledger(), time.Now)
		if err != nil {
			return err
		}
		deps.Drafter = model
	}
	// Types the base image may not know.
	for ext, kind := range map[string]string{".glb": "model/gltf-binary", ".webmanifest": "application/manifest+json"} {
		if err := mime.AddExtensionType(ext, kind); err != nil {
			return err
		}
	}

	web := &http.Server{
		Addr:              fmt.Sprintf(":%d", cfg.Port),
		Handler:           (&httpapi.Server{Config: cfg, Store: stored, Ask: deps, Log: log, Now: time.Now}).Handler(),
		ReadHeaderTimeout: time.Duration(cfg.HTTP.ReadTimeoutS) * time.Second,
		ReadTimeout:       time.Duration(cfg.HTTP.ReadTimeoutS) * time.Second,
		WriteTimeout:      time.Duration(cfg.HTTP.WriteTimeoutS) * time.Second,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	failed := make(chan error, 1)
	go func() { failed <- web.ListenAndServe() }()
	log.Info("server ready", "port", cfg.Port, "projects", len(inv.Projects), "llm", cfg.LLM.Active)
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	ending, cancel := context.WithTimeout(context.Background(), time.Duration(cfg.HTTP.ShutdownTimeoutS)*time.Second)
	defer cancel()
	return web.Shutdown(ending)
}

// loadInventory reads the site's own committed content: src/content/layout.json and the runtime profile
// pieces. A piece that does not parse is skipped and logged, as the browser does.
func loadInventory(log *slog.Logger, site string) (*inventory.Inventory, error) {
	layout, err := os.ReadFile(filepath.Join(site, "src/content/layout.json"))
	if err != nil {
		return nil, errors.New("src/content/layout.json not found: run from server/ or set SITE_DIR to the repository root")
	}
	var list struct {
		Pieces []string `json:"pieces"`
	}
	folder := filepath.Join(site, "public/profile-pieces")
	if raw, err := os.ReadFile(filepath.Join(folder, "index.json")); err != nil || json.Unmarshal(raw, &list) != nil {
		log.Warn("no profile pieces index")
	}
	pieces := make([][]byte, 0, len(list.Pieces)+1)
	for _, name := range list.Pieces {
		if name != filepath.Base(name) || !strings.HasSuffix(name, ".json") {
			log.Warn("profile piece skipped", "reason", "not a plain .json name")
			continue
		}
		raw, err := os.ReadFile(filepath.Join(folder, name))
		if err == nil {
			_, err = inventory.New(layout, raw)
		}
		if err != nil {
			log.Warn("profile piece skipped", "file", name, "error", err.Error())
			continue
		}
		pieces = append(pieces, raw)
	}
	return inventory.New(layout, append(pieces, content.Catalog)...)
}

// newID returns random characters from the alphabet a share id allows.
func newID(chars int) string {
	return strings.ToLower(rand.Text())[:min(chars, 26)] // rand.Text: 26 base32 characters, a-z and 2-7
}
