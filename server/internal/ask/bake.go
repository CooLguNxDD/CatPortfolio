package ask

import (
	"context"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/CooLguNxDD/CatPortfolio/server/internal/inventory"
)

// name keeps the letters, digits and plain punctuation of a company or role. The words come from a
// visitor and end up on a page they can share, so nothing else gets through.
func name(s string, maxChars int) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || strings.ContainsRune(" .,&+#/-'()", r) {
			return r
		}
		return -1
	}, s)
	return strings.TrimRight(clip(strings.Join(strings.Fields(s), " "), maxChars), " .,-")
}

// slug is the readable half of a share id: only what src/lib/jobId.ts accepts.
func slug(s string, maxChars int) string {
	s = strings.Join(strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return (r < 'a' || r > 'z') && (r < '0' || r > '9')
	}), "_")
	return strings.TrimRight(clip(s, maxChars), "_")
}

// bake makes a view for one job: the committed page with the projects that fit first and lit up. The
// saved page holds no model text, only the owner's own words and the cleaned job name.
func (t *turn) bake(ctx context.Context) Envelope {
	cfg, copy := t.Config.Bake, t.Config.Ask.Copy
	job := Job{Company: name(t.draft.Job.Company, cfg.NameMaxChars), Role: name(t.draft.Job.Role, cfg.NameMaxChars)}
	if job.Company == "" || job.Role == "" {
		return t.answer()
	}
	fit := t.known(t.draft.HighlightSlugs, t.Config.Ask.HighlightsMax)
	if len(fit) == 0 {
		fit = t.known(Match(&t.Config.Ask, t.Inventory, t.question).HighlightSlugs, t.Config.Ask.HighlightsMax)
	}
	if len(fit) == 0 {
		fit = []string{t.Inventory.Projects[0].Slug}
	}

	values := map[string]string{"company": job.Company, "role": job.Role}
	label := fill(copy["bake_label"], values)
	layout := t.tailor(job, fit, label)
	first := make([]inventory.Project, len(fit))
	for i, s := range fit {
		first[i] = *t.Inventory.Get(s)
	}
	values["titles"] = titles(first)

	env := Envelope{Status: "success", HighlightSlugs: fit, Audience: cfg.Audience, Layout: layout}
	id := strings.TrimLeft(slug(job.Company+" "+job.Role, cfg.SlugMaxChars)+"_"+t.NewID(cfg.IDChars), "_")
	if t.Saver == nil {
		env.Summary = fill(copy["bake_answer_unsaved"], values)
		return env
	}
	if err := t.Saver.Save(ctx, id, layout); err != nil {
		t.trace.SaveError = err
		env.Summary = fill(copy["bake_answer_unsaved"], values)
		return env
	}
	env.Summary = fill(copy["bake_answer"], values)
	env.ShortID, env.QueryParam = id, "j="+id
	return env
}

func (t *turn) tailor(job Job, fit []string, label string) inventory.Object {
	layout := t.Inventory.Layout()
	meta, _ := layout["meta"].(inventory.Object)
	if meta == nil {
		meta = inventory.Object{}
		layout["meta"] = meta
	}
	meta["generatedAt"] = t.Now().UTC().Format(time.RFC3339)
	meta["audience"] = t.Config.Bake.Audience
	meta["curationLabel"] = label
	meta["jobCompany"], meta["jobRole"], meta["tailored"] = job.Company, job.Role, true
	meta["highlightSlugs"] = fit

	tank := inventory.FirstOfType(layout, "fishTank")
	if tank == nil {
		return layout
	}
	var slugs []string
	props, _ := tank["props"].(inventory.Object)
	own, _ := props["fish"].([]any)
	for _, f := range own {
		if o, ok := f.(inventory.Object); ok {
			s, _ := o["slug"].(string)
			slugs = append(slugs, s)
		}
	}
	for _, s := range fit {
		if !slices.Contains(slugs, s) {
			slugs = append(slugs, s)
		}
	}
	// The best fit first, everything else in its usual order.
	slices.SortStableFunc(slugs, func(a, b string) int { return place(fit, a) - place(fit, b) })
	fillTank(tank, t.Inventory, slugs, fit, nil)
	tank["props"].(inventory.Object)["curationLabel"] = label
	return layout
}

func place(fit []string, slug string) int {
	if i := slices.Index(fit, slug); i >= 0 {
		return i
	}
	return len(fit)
}
