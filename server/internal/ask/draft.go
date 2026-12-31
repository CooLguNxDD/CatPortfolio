package ask

import (
	"cmp"
	"slices"
	"strings"
	"unicode"

	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/inventory"
)

// Draft is an answer before it is checked against the inventory. The model fills it (the shape is
// config/draft.schema.json); without a model, Match does.
type Draft struct {
	Answer         string      `json:"answer"`
	FocusSlug      string      `json:"focus_slug"`
	HighlightSlugs []string    `json:"highlight_slugs"`
	Recommend      []Recommend `json:"recommend"`
	Job            Job         `json:"job"`
}

type Recommend struct {
	Slug   string `json:"slug"`
	Reason string `json:"reason"`
}

type Job struct {
	Company string `json:"company"`
	Role    string `json:"role"`
}

func words(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	})
}

// terms are the words of a question worth matching, with their declared synonyms.
func terms(cfg *config.Ask, question string) map[string]bool {
	out := map[string]bool{}
	for _, w := range words(question) {
		if slices.Contains(cfg.StopWords, w) {
			continue
		}
		out[w] = true
		for _, s := range cfg.Synonyms[w] {
			out[s] = true
		}
	}
	return out
}

// Rank returns the projects that match a question, best first; equal scores keep the inventory order.
func Rank(cfg *config.Ask, inv *inventory.Inventory, question string) []inventory.Project {
	want := terms(cfg, question)
	type scored struct {
		project inventory.Project
		score   float64
	}
	var hits []scored
	for _, p := range inv.Projects {
		fields := map[string]string{
			"slug": p.Slug, "title": p.Title, "species": p.Species, "tags": strings.Join(p.Tags, " "),
			"blurb": p.Blurb, "description": p.Description,
		}
		score := 0.0
		for name, value := range fields {
			has := map[string]bool{}
			for _, w := range words(value) {
				has[w] = true
			}
			for w := range want {
				if has[w] {
					score += cfg.Weights[name]
				}
			}
		}
		if score >= cfg.MinScore {
			hits = append(hits, scored{p, score})
		}
	}
	slices.SortStableFunc(hits, func(a, b scored) int { return cmp.Compare(b.score, a.score) })
	out := make([]inventory.Project, len(hits))
	for i, h := range hits {
		out[i] = h.project
	}
	return out
}

func fill(template string, values map[string]string) string {
	pairs := make([]string, 0, len(values)*2)
	for k, v := range values {
		pairs = append(pairs, "{"+k+"}", v)
	}
	return strings.NewReplacer(pairs...).Replace(template)
}

func titles(projects []inventory.Project) string {
	names := make([]string, len(projects))
	for i, p := range projects {
		names[i] = p.Title
	}
	return strings.Join(names, ", ")
}

// Match drafts an answer from the data alone: the best matching project, told in its own words.
func Match(cfg *config.Ask, inv *inventory.Inventory, question string) Draft {
	hits := Rank(cfg, inv, question)
	if len(hits) == 0 {
		return Draft{Answer: fill(cfg.Copy["no_match"], map[string]string{"titles": titles(inv.Projects)})}
	}
	best := hits[0]
	lines := []string{fill(cfg.Copy["project"], map[string]string{
		"title": best.Title, "description": cmp.Or(best.Description, best.Blurb),
	})}
	if len(best.Metrics) > 0 {
		lines = append(lines, "")
	}
	for _, m := range best.Metrics {
		lines = append(lines, fill(cfg.Copy["metric"], map[string]string{"label": m.Label, "value": m.Value}))
	}
	draft := Draft{Answer: strings.Join(lines, "\n"), FocusSlug: best.Slug}
	for _, p := range hits {
		draft.HighlightSlugs = append(draft.HighlightSlugs, p.Slug)
	}
	return draft
}
