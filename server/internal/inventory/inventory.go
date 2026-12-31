// Package inventory is what the backend knows about the portfolio: the committed layout, the runtime
// profile pieces and the catalog. Pure: callers pass the bytes.
package inventory

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
)

// Object is a decoded JSON object that is passed through without losing fields this code does not know.
type Object = map[string]any

type Metric struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

// Project is one specimen. Raw is the whole specimen as authored, for the tank.
type Project struct {
	Slug        string   `json:"slug"`
	Title       string   `json:"title"`
	Species     string   `json:"species"`
	Tags        []string `json:"tags"`
	Blurb       string   `json:"blurb"`
	Description string   `json:"description"`
	Metrics     []Metric `json:"metrics"`
	StartYear   *float64 `json:"startYear"`
	EndYear     *float64 `json:"endYear"`

	Raw Object `json:"-"`
}

type Inventory struct {
	Projects []Project // tank order, then pieces, then catalog; one row per slug
	layout   []byte
}

type fishList struct {
	Fish []json.RawMessage `json:"fish"`
}

// New builds the inventory. Each piece has the profile piece shape ({"fish": [...]}); a later source
// replaces an earlier project with the same slug, as the browser does.
func New(layout []byte, pieces ...[]byte) (*Inventory, error) {
	inv := &Inventory{layout: layout}
	var page struct {
		Blocks []struct {
			Type  string   `json:"type"`
			Props fishList `json:"props"`
		} `json:"blocks"`
	}
	if err := json.Unmarshal(layout, &page); err != nil {
		return nil, fmt.Errorf("layout: %w", err)
	}
	for _, b := range page.Blocks {
		if err := inv.add(b.Props.Fish); err != nil {
			return nil, fmt.Errorf("layout: %w", err)
		}
	}
	for i, p := range pieces {
		var list fishList
		if err := json.Unmarshal(p, &list); err != nil {
			return nil, fmt.Errorf("piece %d: %w", i, err)
		}
		if err := inv.add(list.Fish); err != nil {
			return nil, fmt.Errorf("piece %d: %w", i, err)
		}
	}
	if len(inv.Projects) == 0 {
		return nil, errors.New("no projects found")
	}
	return inv, nil
}

func (inv *Inventory) add(fish []json.RawMessage) error {
	for _, raw := range fish {
		var p Project
		if err := json.Unmarshal(raw, &p); err != nil {
			return err
		}
		if err := json.Unmarshal(raw, &p.Raw); err != nil {
			return err
		}
		if p.Slug == "" || p.Title == "" {
			return errors.New("a project needs a slug and a title")
		}
		if i := inv.index(p.Slug); i >= 0 {
			inv.Projects[i] = p
			continue
		}
		inv.Projects = append(inv.Projects, p)
	}
	return nil
}

func (inv *Inventory) index(slug string) int {
	return slices.IndexFunc(inv.Projects, func(p Project) bool { return p.Slug == slug })
}

// Get returns the project with this slug, or nil.
func (inv *Inventory) Get(slug string) *Project {
	if i := inv.index(slug); i >= 0 {
		return &inv.Projects[i]
	}
	return nil
}

// Layout returns a fresh copy of the committed layout that the caller may change.
func (inv *Inventory) Layout() Object {
	var out Object
	// New already parsed these bytes, so this cannot fail.
	_ = json.Unmarshal(inv.layout, &out)
	return out
}

// Blocks returns the blocks of a decoded layout.
func Blocks(layout Object) []Object {
	list, _ := layout["blocks"].([]any)
	out := make([]Object, 0, len(list))
	for _, b := range list {
		if o, ok := b.(Object); ok {
			out = append(out, o)
		}
	}
	return out
}

// FirstOfType returns the first block of a type, or nil.
func FirstOfType(layout Object, kind string) Object {
	for _, b := range Blocks(layout) {
		if b["type"] == kind {
			return b
		}
	}
	return nil
}

// Facts returns the props of the named block types, for grounding an answer.
func (inv *Inventory) Facts(types []string) []Object {
	var out []Object
	for _, b := range Blocks(inv.Layout()) {
		if kind, _ := b["type"].(string); slices.Contains(types, kind) {
			out = append(out, Object{"type": kind, "props": b["props"]})
		}
	}
	return out
}
