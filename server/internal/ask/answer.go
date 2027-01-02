package ask

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/inventory"
)

// Drafter writes a draft with a model. An error means "use the data alone", never a failed answer.
type Drafter interface {
	Draft(ctx context.Context, question string, page PageContext) (Draft, error)
}

// Saver keeps a visitor's tailored layout under a share id.
type Saver interface {
	Save(ctx context.Context, id string, layout inventory.Object) error
}

type Deps struct {
	Config    *config.Config
	Inventory *inventory.Inventory
	Drafter   Drafter // nil: answer from the data alone
	Saver     Saver   // nil: tailored views get no share link
	Now       func() time.Time
	NewID     func(chars int) string
}

// Envelope is the answer in the names src/api/harness.ts reads. Fields are only ever added.
type Envelope struct {
	Status          string             `json:"status"`
	Summary         string             `json:"summary"`
	FocusSlug       string             `json:"focus_slug,omitempty"`
	HighlightSlugs  []string           `json:"highlight_slugs,omitempty"`
	Recommendations []Recommendation   `json:"recommendations,omitempty"`
	Blocks          []inventory.Object `json:"blocks,omitempty"`
	PatchedBlockIDs []string           `json:"patched_block_ids,omitempty"`
	ShortID         string             `json:"short_id,omitempty"`
	QueryParam      string             `json:"query_param,omitempty"`
	Audience        string             `json:"audience,omitempty"`
	Layout          inventory.Object   `json:"layout,omitempty"`
}

type Recommendation struct {
	Slug   string   `json:"slug"`
	Name   string   `json:"name"`
	Blurb  string   `json:"blurb"`
	Tags   []string `json:"tags"`
	Reason string   `json:"reason"`
	InTank bool     `json:"in_tank"`
}

// Trace says how an answer was made, for the log. It never holds the question.
type Trace struct {
	Intent     string
	DraftError error
	SaveError  error
	ByModel    bool
}

type turn struct {
	Deps
	question string
	page     PageContext
	draft    Draft
	trace    *Trace
}

// handlers answers each intent id. The ids are declared in config ask.intents; "ask" is the default
// and "add" is the chat panel's own button.
var handlers = map[string]func(context.Context, *turn) Envelope{
	"ask":   func(_ context.Context, t *turn) Envelope { return t.answer() },
	"add":   func(_ context.Context, t *turn) Envelope { return t.add() },
	"spawn": func(_ context.Context, t *turn) Envelope { return t.spawn() },
	"bake":  func(ctx context.Context, t *turn) Envelope { return t.bake(ctx) },
}

// Answer runs one turn.
func Answer(ctx context.Context, d Deps, message string) (Envelope, Trace) {
	question, page := ParseMessage(message, d.Config.Ask.QuestionMaxChars)
	if len(page.TankSlugs) > d.Config.Ask.TankMax {
		page.TankSlugs = page.TankSlugs[:d.Config.Ask.TankMax]
	}
	t := &turn{Deps: d, question: question, page: page, trace: &Trace{Intent: "ask"}}
	if len(page.AddSlugs) > 0 {
		t.trace.Intent = "add"
		return handlers["add"](ctx, t), *t.trace
	}

	var named Job
	for _, intent := range d.Config.Ask.Intents {
		if m := intent.Regexp.FindStringSubmatch(question); m != nil {
			t.trace.Intent = intent.ID
			named = jobFrom(intent, m)
			break
		}
	}
	t.write(ctx)
	if !t.trace.ByModel { // a model that names no job has read the question better than the pattern
		t.draft.Job = named
	}
	isJob := t.draft.Job.Role != "" && t.draft.Job.Company != ""
	if isJob {
		t.trace.Intent = "bake"
	} else if t.trace.Intent == "bake" {
		t.trace.Intent = "ask"
	}
	return handlers[t.trace.Intent](ctx, t), *t.trace
}

func jobFrom(intent config.Intent, match []string) Job {
	named := map[string]string{}
	for i, name := range intent.Regexp.SubexpNames() {
		named[name] = match[i]
	}
	return Job{Company: named["company"], Role: named["role"]}
}

// write fills the draft with the model, or from the data when there is none or it fails.
func (t *turn) write(ctx context.Context) {
	if t.Drafter != nil {
		draft, err := t.Drafter.Draft(ctx, t.question, t.forModel())
		if err == nil && strings.TrimSpace(draft.Answer) != "" {
			t.draft, t.trace.ByModel = draft, true
			return
		}
		t.trace.DraftError = err
	}
	t.draft = Match(&t.Config.Ask, t.Inventory, t.question)
}

// forModel is the page context with nothing in it but known words: it goes into a paid prompt.
func (t *turn) forModel() PageContext {
	view := "tank"
	if t.page.View == "text" {
		view = "text"
	}
	return PageContext{View: view, TankSlugs: t.known(t.page.TankSlugs, t.Config.Ask.TankMax)}
}

func (t *turn) inTank(slug string) bool { return slices.Contains(t.page.TankSlugs, slug) }

// known keeps the slugs that name a real project, once each.
func (t *turn) known(slugs []string, limit int) []string {
	var out []string
	for _, s := range slugs {
		if t.Inventory.Get(s) != nil && !slices.Contains(out, s) && len(out) < limit {
			out = append(out, s)
		}
	}
	return out
}

// answer builds a plain answer: nothing on the page changes.
func (t *turn) answer() Envelope {
	cfg := t.Config.Ask
	env := Envelope{
		Status:         "success",
		Summary:        clip(t.draft.Answer, cfg.AnswerMaxChars),
		HighlightSlugs: t.known(t.draft.HighlightSlugs, cfg.HighlightsMax),
	}
	// Only a fish that is on screen can be focused; another project is offered as a chip instead.
	offer := t.draft.Recommend
	if focus := t.Inventory.Get(t.draft.FocusSlug); focus != nil && t.inTank(focus.Slug) {
		env.FocusSlug = focus.Slug
	} else if focus != nil {
		offer = append([]Recommend{{Slug: focus.Slug}}, offer...)
	}
	for _, p := range t.Inventory.Projects { // fills what the draft left open, outside projects first
		if !t.inTank(p.Slug) {
			offer = append(offer, Recommend{Slug: p.Slug})
		}
	}
	env.HighlightSlugs = slices.DeleteFunc(env.HighlightSlugs, func(s string) bool { return !t.inTank(s) })
	env.Recommendations = t.recommend(offer, env.FocusSlug)
	return env
}

func (t *turn) recommend(offer []Recommend, focus string) []Recommendation {
	cfg := t.Config.Ask
	var out []Recommendation
	for _, r := range offer {
		p := t.Inventory.Get(r.Slug)
		taken := slices.ContainsFunc(out, func(o Recommendation) bool { return o.Slug == r.Slug })
		if p == nil || taken || p.Slug == focus || len(out) >= cfg.RecommendationsMax {
			continue
		}
		reason := clip(r.Reason, cfg.ReasonMaxChars)
		if reason == "" {
			reason = cfg.Copy["recommend_reason"]
		}
		out = append(out, Recommendation{
			Slug: p.Slug, Name: p.Title, Blurb: p.Blurb, Tags: p.Tags, Reason: reason, InTank: t.inTank(p.Slug),
		})
	}
	return out
}

// add puts the asked projects in the tank. No model: the words are the project's own.
func (t *turn) add() Envelope {
	cfg := t.Config.Ask
	slugs := t.known(t.page.AddSlugs, cfg.HighlightsMax)
	if len(slugs) == 0 {
		return Envelope{Status: "success", Summary: cfg.Copy["add_unknown"]}
	}
	p := t.Inventory.Get(slugs[0])
	env := Envelope{
		Status:         "success",
		FocusSlug:      p.Slug,
		HighlightSlugs: slugs,
	}
	t.patchTank(&env, slugs, slugs)
	words := "added"
	if env.Blocks[0]["type"] == "card" { // the tank could not be rebuilt, so nothing was added to it
		words = "added_card"
	}
	env.Summary = fill(cfg.Copy[words], map[string]string{"title": p.Title, "blurb": p.Blurb})
	return env
}

// spawn answers, and brings the projects it names into the tank when they are not there yet.
func (t *turn) spawn() Envelope {
	env := t.answer()
	// The project in focus was asked for too, also when the model lists no highlights.
	named := t.known(append([]string{t.draft.FocusSlug}, t.draft.HighlightSlugs...), t.Config.Ask.HighlightsMax)
	missing := slices.DeleteFunc(slices.Clone(named), t.inTank)
	if len(missing) == 0 {
		return env
	}
	env.HighlightSlugs = named
	if slices.Contains(named, t.draft.FocusSlug) {
		env.FocusSlug = t.draft.FocusSlug // patchTank takes it back when the fish does not arrive
	}
	arrived := t.patchTank(&env, named, missing)
	var offer []Recommend // what was asked for and did not arrive comes first
	for _, slug := range missing {
		offer = append(offer, Recommend{Slug: slug})
	}
	for _, r := range env.Recommendations {
		offer = append(offer, Recommend{Slug: r.Slug, Reason: r.Reason})
	}
	offer = slices.DeleteFunc(offer, func(r Recommend) bool { return slices.Contains(arrived, r.Slug) })
	env.Recommendations = t.recommend(offer, env.FocusSlug)
	return env
}

// patchTank adds one block to the envelope: the tank with the shown projects in it, wanted among them. When
// the page has a fish this backend does not know (a view made elsewhere), rebuilding the tank would lose it,
// so the first wanted project arrives as a card instead. It returns the projects that arrived.
func (t *turn) patchTank(env *Envelope, show, wanted []string) []string {
	slugs := slices.Clone(t.page.TankSlugs)
	for _, s := range show {
		if !slices.Contains(slugs, s) {
			slugs = append(slugs, s)
		}
	}
	block := inventory.FirstOfType(t.Inventory.Layout(), "fishTank")
	if block == nil || len(slugs) > t.Config.Ask.TankMax || slices.ContainsFunc(slugs, t.unknown) {
		wanted = wanted[:1]
		block = cardFor(t.Inventory.Get(wanted[0]))
		// A card is not a fish: nothing outside the tank can be focused or lit.
		if !t.inTank(env.FocusSlug) {
			env.FocusSlug = ""
		}
		env.HighlightSlugs = slices.DeleteFunc(slices.Clone(env.HighlightSlugs), func(s string) bool { return !t.inTank(s) })
	} else {
		if i := slices.IndexFunc(t.page.BlockIndex, func(b struct {
			ID   string `json:"id"`
			Type string `json:"type"`
		}) bool {
			return b.Type == "fishTank" && b.ID != ""
		}); i >= 0 {
			block["id"] = clip(t.page.BlockIndex[i].ID, t.Config.Ask.ReasonMaxChars)
		}
		// Only what changes. The browser keeps the page's own title, label and theme (mergeBlockPatch).
		own, _ := block["props"].(inventory.Object)
		block["props"] = inventory.Object{"timeSpan": own["timeSpan"]}
		fillTank(block, t.Inventory, slugs, show, t.page.TimeSpan)
	}
	id, _ := block["id"].(string)
	env.Blocks, env.PatchedBlockIDs = []inventory.Object{block}, []string{id}
	return wanted
}

func (t *turn) unknown(slug string) bool { return t.Inventory.Get(slug) == nil }

func cardFor(p *inventory.Project) inventory.Object {
	card := inventory.Object{
		"type": "card", "id": "card-" + p.Slug,
		"props": inventory.Object{
			"title": p.Title, "body": p.Description, "tags": p.Tags, "domain": p.Species,
		},
	}
	if link, ok := p.Raw["link"]; ok {
		card["props"].(inventory.Object)["links"] = []any{link}
	}
	return card
}

// fillTank sets the fish of a tank block and widens its year range to cover them.
func fillTank(block inventory.Object, inv *inventory.Inventory, slugs, highlight []string, span *Span) {
	props, _ := block["props"].(inventory.Object)
	if props == nil {
		props = inventory.Object{}
		block["props"] = props
	}
	fish := make([]any, 0, len(slugs))
	low, high, dated := 0.0, 0.0, false
	if span != nil && span.Min < span.Max {
		low, high, dated = span.Min, span.Max, true
	} else if own, ok := props["timeSpan"].(inventory.Object); ok {
		low, _ = own["min"].(float64)
		high, _ = own["max"].(float64)
		dated = low < high
	}
	for _, s := range slugs {
		p := inv.Get(s)
		fish = append(fish, p.Raw)
		for _, year := range []*float64{p.StartYear, p.EndYear} {
			if dated && year != nil {
				low, high = min(low, *year), max(high, *year)
			}
		}
	}
	props["fish"], props["highlightSlugs"] = fish, highlight
	delete(props, "timeSpan")
	if dated {
		props["timeSpan"] = inventory.Object{"min": low, "max": high}
	}
}
