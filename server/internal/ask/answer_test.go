package ask

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/CooLguNxDD/CatPortfolio/server/content"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/inventory"
)

var update = flag.Bool("update", false, "rewrite contract/answer-*.json")

type stubDrafter struct {
	draft Draft
	err   error
}

func (s stubDrafter) Draft(context.Context, string, PageContext) (Draft, error) {
	return s.draft, s.err
}

// spyDrafter keeps what the model would have been sent.
type spyDrafter struct{ page *PageContext }

func (s spyDrafter) Draft(_ context.Context, _ string, page PageContext) (Draft, error) {
	*s.page = page
	return Draft{Answer: "ok"}, nil
}

func TestOnlyKnownWordsReachTheModel(t *testing.T) {
	var sent PageContext
	d := deps(t)
	d.Drafter = spyDrafter{&sent}
	Answer(context.Background(), d, wrap(t, "hi", map[string]any{
		"view": strings.Repeat("x", 9000), "tank_slugs": []string{"weltel-ai", strings.Repeat("y", 9000)}, "add_slugs": []string{}}))
	if sent.View != "tank" || !slices.Equal(sent.TankSlugs, []string{"weltel-ai"}) {
		t.Errorf("%.80s %.80v", sent.View, sent.TankSlugs)
	}
}

// Without a model every prompt the site itself offers must still find a project.
func TestOfferedPromptsFindAProject(t *testing.T) {
	d := deps(t)
	prompts := []string{"Show me your infra / SRE work", "What is the deepest system you built?", "Show all MCP agent tooling"}
	props := inventory.FirstOfType(d.Inventory.Layout(), "quickActions")["props"].(inventory.Object)
	for _, a := range props["actions"].([]any) {
		prompts = append(prompts, a.(inventory.Object)["prompt"].(string))
	}
	for _, p := range prompts {
		if len(Rank(&d.Config.Ask, d.Inventory, p)) == 0 {
			t.Errorf("%q finds nothing", p)
		}
	}
}

type stubSaver struct{ err error }

func (s stubSaver) Save(context.Context, string, inventory.Object) error { return s.err }

func deps(t *testing.T) Deps {
	t.Helper()
	cfg, err := config.Load(func(string) string { return "" })
	if err != nil {
		t.Fatal(err)
	}
	layout, err := os.ReadFile("../../contract/page.json") // fixed, so a content edit cannot change the answer files
	if err != nil {
		t.Fatal(err)
	}
	inv, err := inventory.New(layout, content.Catalog)
	if err != nil {
		t.Fatal(err)
	}
	return Deps{
		Config: cfg, Inventory: inv, Saver: stubSaver{},
		Now:   func() time.Time { return time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC) },
		NewID: func(n int) string { return strings.Repeat("x", n) },
	}
}

var tank = []string{"weltel-ai", "weltel-devops", "weltel-mobile", "weltel-platform"}

func wrap(t *testing.T, question string, page map[string]any) string {
	t.Helper()
	raw, err := json.Marshal(page)
	if err != nil {
		t.Fatal(err)
	}
	return "rules\n\n---\n\n" + questionMark + question + directiveMark + " (x). " + contextMark + string(raw) + "]"
}

// The message the chat panel really sends, written by scripts/__tests__/backend-contract.test.ts.
func TestParseMessageReadsWhatTheChatPanelSends(t *testing.T) {
	raw, err := os.ReadFile("../../contract/ask-message.txt")
	if err != nil {
		t.Fatal(err)
	}
	question, page := ParseMessage(string(raw), 6000)
	if question != "What did you build with MCP?" {
		t.Errorf("question = %q", question)
	}
	if !slices.Equal(page.TankSlugs, tank) || page.View != "tank" || !slices.Equal(page.AddSlugs, []string{"whiskers-agent"}) || len(page.BlockIndex) == 0 {
		t.Errorf("page = %+v", page)
	}
}

func TestParseMessageOddInput(t *testing.T) {
	for name, c := range map[string]struct {
		message, question string
		max               int
	}{
		"no wrapping":        {"hello", "hello", 100},
		"context not JSON":   {questionMark + "hi" + directiveMark + contextMark + "{oops]", "hi", 100},
		"cut on a character": {"héllo wörld", "hé", 2},
		"crlf directive":     {questionMark + "hi\r\n\r\n[System: CatPortfolio ask turn (x). " + contextMark + "{}]", "hi", 100},
		"empty":              {"", "", 100},
	} {
		if q, page := ParseMessage(c.message, c.max); q != c.question || len(page.TankSlugs) != 0 {
			t.Errorf("%s: %q %+v", name, q, page)
		}
	}
}

// Each answer kind is kept as a file that the browser's own parsers read in backend-contract.test.ts.
func TestAnswersMatchTheContractFiles(t *testing.T) {
	page := map[string]any{"view": "tank", "tank_slugs": tank}
	add := map[string]any{"view": "tank", "tank_slugs": tank, "add_slugs": []string{"whiskers-agent"}}
	for file, c := range map[string]struct {
		question, intent string
		page             map[string]any
	}{
		"answer-ask.json":  {"How did AWS costs drop with Terraform?", "ask", page},
		"answer-add.json":  {"Add whiskers-agent to the tank", "add", add},
		"answer-bake.json": {"Bake a portfolio for an AI Developer role at DummyAI Labs", "bake", page},
	} {
		env, trace := Answer(context.Background(), deps(t), wrap(t, c.question, c.page))
		if trace.Intent != c.intent {
			t.Errorf("%s: intent %q", file, trace.Intent)
		}
		got, err := json.MarshalIndent(env, "", "  ")
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, '\n')
		path := "../../contract/" + file
		if *update {
			if err := os.WriteFile(path, got, 0o644); err != nil {
				t.Fatal(err)
			}
		}
		want, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if strings.ReplaceAll(string(want), "\r\n", "\n") != string(got) {
			t.Errorf("%s changed; if meant, run: go test ./internal/ask -update", file)
		}
	}
}

func TestAnswerRouting(t *testing.T) {
	good := Draft{Answer: "Model words.", FocusSlug: "weltel-ai", HighlightSlugs: []string{"weltel-ai", "made-up", "whiskers-agent"},
		Recommend: []Recommend{{Slug: "made-up"}, {Slug: "weltel-mobile", Reason: "Phones"}}}
	job := good
	job.Job = Job{Company: "Acme <script>", Role: "SRE"}
	page := map[string]any{"view": "tank", "tank_slugs": tank}
	foreign := map[string]any{"view": "tank", "tank_slugs": []string{"from-another-bake"}}

	for name, c := range map[string]struct {
		question string
		page     map[string]any
		drafter  Drafter
		saver    Saver
		check    func(Envelope, Trace) bool
	}{
		"model answer, invented projects dropped": {"tell me", page, stubDrafter{draft: good}, stubSaver{}, func(e Envelope, tr Trace) bool {
			return tr.ByModel && e.Summary == "Model words." && e.FocusSlug == "weltel-ai" && len(e.Blocks) == 0 &&
				slices.Equal(e.HighlightSlugs, []string{"weltel-ai"}) && e.Recommendations[0].Slug == "weltel-mobile"
		}},
		"model down, data answers": {"terraform", page, stubDrafter{err: errors.New("x")}, stubSaver{}, func(e Envelope, tr Trace) bool {
			return !tr.ByModel && tr.DraftError != nil && e.FocusSlug == "weltel-devops"
		}},
		"model says nothing, data answers": {"terraform", page, stubDrafter{}, stubSaver{}, func(e Envelope, _ Trace) bool {
			return e.FocusSlug == "weltel-devops"
		}},
		"a question that only sounds like a bake": {"What did you build for clinicians at WelTel?", page, nil, stubSaver{}, func(e Envelope, tr Trace) bool {
			return tr.Intent == "ask" && e.Layout == nil
		}},
		"a list is not a bake": {"Make a list of things you built for the hospital at WelTel", page, nil, stubSaver{}, func(e Envelope, tr Trace) bool {
			return tr.Intent == "ask" && e.Layout == nil
		}},
		"the model's reading beats the pattern": {"Bake a cake for my son at Acme", page, stubDrafter{draft: good}, stubSaver{}, func(e Envelope, tr Trace) bool {
			return tr.Intent == "ask" && e.Layout == nil
		}},
		"nothing matches": {"zebra xylophone", page, nil, stubSaver{}, func(e Envelope, _ Trace) bool {
			return strings.Contains(e.Summary, "don't have a project") && e.FocusSlug == "" && len(e.Blocks) == 0
		}},
		"show brings a missing project in": {"Show all MCP agent tooling", page, stubDrafter{draft: good}, stubSaver{}, func(e Envelope, _ Trace) bool {
			return len(e.Blocks) == 1 && e.Blocks[0]["type"] == "fishTank" && slices.Contains(e.HighlightSlugs, "whiskers-agent")
		}},
		"show brings in the project in focus": {"Show CatPortfolio", page, stubDrafter{draft: Draft{Answer: "a", FocusSlug: "catportfolio"}}, stubSaver{}, func(e Envelope, _ Trace) bool {
			return len(e.Blocks) == 1 && e.Blocks[0]["type"] == "fishTank" && e.FocusSlug == "catportfolio" && slices.Equal(e.HighlightSlugs, []string{"catportfolio"}) &&
				!slices.ContainsFunc(e.Recommendations, func(r Recommendation) bool { return r.Slug == "catportfolio" })
		}},
		"a question never changes the tank": {"Tell me about CatPortfolio", page, stubDrafter{draft: Draft{Answer: "a", FocusSlug: "catportfolio"}}, stubSaver{}, func(e Envelope, _ Trace) bool {
			return len(e.Blocks) == 0 && e.FocusSlug == "" && e.Recommendations[0].Slug == "catportfolio"
		}},
		"a tank with unknown fish is not rebuilt": {"Add it", map[string]any{"tank_slugs": foreign["tank_slugs"], "add_slugs": []string{"catportfolio"}}, nil, stubSaver{}, func(e Envelope, _ Trace) bool {
			return len(e.Blocks) == 1 && e.Blocks[0]["type"] == "card" && e.FocusSlug == "" && len(e.HighlightSlugs) == 0 &&
				strings.Contains(e.Summary, "as a card")
		}},
		"show with unknown fish: the missing project is the card, the rest stay offered": {"Show all MCP agent tooling",
			map[string]any{"tank_slugs": []string{"weltel-ai", "from-another-bake"}}, stubDrafter{draft: Draft{Answer: "a", FocusSlug: "weltel-ai",
				HighlightSlugs: []string{"weltel-ai", "whiskers-agent", "catportfolio"}}}, stubSaver{}, func(e Envelope, _ Trace) bool {
				offered := func(slug string) bool {
					return slices.ContainsFunc(e.Recommendations, func(r Recommendation) bool { return r.Slug == slug })
				}
				return e.Blocks[0]["id"] == "card-whiskers-agent" && e.FocusSlug == "weltel-ai" && slices.Equal(e.HighlightSlugs, []string{"weltel-ai"}) &&
					!offered("whiskers-agent") && offered("catportfolio")
			}},
		"adding an unknown project": {"Add it", map[string]any{"tank_slugs": tank, "add_slugs": []string{"../etc"}}, nil, stubSaver{}, func(e Envelope, _ Trace) bool {
			return len(e.Blocks) == 0 && e.Summary != ""
		}},
		"a job found by the model, name cleaned": {"we need an SRE", page, stubDrafter{draft: job}, stubSaver{}, func(e Envelope, tr Trace) bool {
			meta := e.Layout["meta"].(inventory.Object)
			return tr.Intent == "bake" && meta["jobCompany"] == "Acme script" && e.ShortID == "acme_script_sre_xxxxxxxxxxxx" &&
				!strings.Contains(marshal(e.Layout), "Model words")
		}},
		"a view that cannot be saved has no link": {"we need an SRE", page, stubDrafter{draft: job}, stubSaver{errors.New("full")}, func(e Envelope, tr Trace) bool {
			return tr.SaveError != nil && e.ShortID == "" && e.Layout != nil
		}},
		"no saver": {"we need an SRE", page, stubDrafter{draft: job}, nil, func(e Envelope, _ Trace) bool {
			return e.ShortID == "" && e.Layout != nil
		}},
		"a job name of only symbols": {"bake it", page, stubDrafter{draft: Draft{Answer: "a", Job: Job{Company: "<>", Role: "$$"}}}, stubSaver{}, func(e Envelope, _ Trace) bool {
			return e.Layout == nil && e.Summary == "a"
		}},
	} {
		d := deps(t)
		d.Drafter, d.Saver = c.drafter, c.saver
		if env, trace := Answer(context.Background(), d, wrap(t, c.question, c.page)); !c.check(env, trace) {
			t.Errorf("%s:\n%s\n%+v", name, marshal(env), trace)
		}
	}
}

func marshal(v any) string {
	raw, _ := json.Marshal(v)
	return string(raw)
}

func TestEveryDeclaredIntentHasAHandler(t *testing.T) {
	for _, intent := range deps(t).Config.Ask.Intents {
		if handlers[intent.ID] == nil {
			t.Errorf("intent %q has no handler", intent.ID)
		}
	}
}
