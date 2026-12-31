package main

import (
	"io"
	"log/slog"
	"os/exec"
	"strings"
	"testing"

	"github.com/CooLguNxDD/CatPortfolio/server/internal/store"
)

// Who may import what inside the module (rules 6 and 7). A new edge is an edit here.
var allowed = map[string]string{
	"config": "", "inventory": "", "limit": "",
	"ask":     "config inventory",
	"store":   "config limit",
	"llm":     "ask config inventory limit",
	"httpapi": "ask config limit store",
}

func TestImportBoundaries(t *testing.T) {
	out, err := exec.Command("go", "list", "-f", `{{.ImportPath}}:{{join .Imports " "}}`, "./internal/...").Output()
	if err != nil {
		t.Fatal(err)
	}
	const root = "/server/internal/"
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		path, imports, _ := strings.Cut(line, ":")
		_, name, _ := strings.Cut(path, root)
		may, listed := allowed[name]
		if !listed {
			t.Errorf("package %s is not listed", name)
		}
		for _, i := range strings.Fields(imports) {
			_, other, inside := strings.Cut(i, root)
			if inside && !strings.Contains(" "+may+" ", " "+other+" ") {
				t.Errorf("%s may not import %s", name, other)
			}
			if pure := name == "ask" || name == "inventory" || name == "limit"; pure && (i == "os" || strings.HasPrefix(i, "net")) {
				t.Errorf("%s is pure and may not import %s", name, i)
			}
		}
	}
}

func TestInventoryHasEverySource(t *testing.T) {
	inv, err := loadInventory(slog.New(slog.NewTextHandler(io.Discard, nil)), "..")
	if err != nil {
		t.Fatal(err)
	}
	for _, slug := range []string{"weltel-ai", "d3-aks-gitops", "whiskers-agent"} { // layout, piece, catalog
		if inv.Get(slug) == nil {
			t.Errorf("%s is missing", slug)
		}
	}
}

func TestNewID(t *testing.T) {
	if a, b := newID(12), newID(12); a == b || len(a) != 12 || !store.ValidID(a) {
		t.Errorf("%q %q", a, b)
	}
}
