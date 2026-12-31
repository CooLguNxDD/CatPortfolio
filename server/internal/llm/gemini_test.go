package llm

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/CooLguNxDD/CatPortfolio/server/internal/ask"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/inventory"
)

func answer(text string) string {
	raw, _ := json.Marshal(map[string]any{"candidates": []any{map[string]any{"content": map[string]any{
		"parts": []any{map[string]any{"text": "thinking", "thought": true}, map[string]any{"text": text}}}}}})
	return string(raw)
}

func client(t *testing.T, url string, daily int) *Client {
	t.Helper()
	env := map[string]string{"LLM_PROVIDER": "gemini-api", "GEMINI_API_KEY": "test-value"}
	cfg, err := config.Load(func(k string) string { return env[k] })
	if err != nil {
		t.Fatal(err)
	}
	cfg.LLM.Providers["gemini-api"] = config.Provider{URL: url + "/{model}", Auth: "api_key"}
	cfg.LLM.DailyCalls = daily
	layout, err := os.ReadFile("../../../src/content/layout.json")
	if err != nil {
		t.Fatal(err)
	}
	inv, err := inventory.New(layout)
	if err != nil {
		t.Fatal(err)
	}
	c, err := New(cfg, inv, nil, time.Now)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestDraft(t *testing.T) {
	good := answer(`{"answer":"Yes","focus_slug":"weltel-ai","highlight_slugs":[],"recommend":[],"job":{"company":"","role":""}}`)
	type step struct {
		status int
		body   string
	}
	for name, c := range map[string]struct {
		steps []step
		daily int
		calls int
		fails bool
	}{
		"answers":               {[]step{{200, good}}, 9, 1, false},
		"tries once more":       {[]step{{503, ""}, {200, good}}, 9, 2, false},
		"wrong shape, then ok":  {[]step{{200, answer("prose")}, {200, good}}, 9, 2, false},
		"gives up":              {[]step{{500, ""}, {500, ""}}, 9, 2, true},
		"retired model":         {[]step{{404, ""}}, 9, 1, true},
		"redirect not followed": {[]step{{302, ""}}, 9, 1, true},
		"daily limit":           {nil, 0, 0, true},
	} {
		calls := 0
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			s := c.steps[min(calls, len(c.steps)-1)]
			calls++
			body, _ := io.ReadAll(r.Body)
			if r.Header.Get("x-goog-api-key") != "test-value" || !strings.Contains(string(body), "weltel-devops") || !strings.Contains(string(body), "responseSchema") {
				t.Errorf("%s: request misses the key, the projects or the answer shape", name)
			}
			w.Header().Set("Location", "/elsewhere")
			w.WriteHeader(s.status)
			_, _ = io.WriteString(w, s.body)
		}))
		draft, err := client(t, srv.URL, c.daily).Draft(context.Background(), "hi", ask.PageContext{})
		srv.Close()
		if (err != nil) != c.fails || calls != c.calls || (!c.fails && draft.Answer != "Yes") {
			t.Errorf("%s: %+v, %v, %d calls", name, draft, err, calls)
		}
		if c.daily == 0 && !errors.Is(err, ErrDailyLimit) {
			t.Errorf("%s: %v", name, err)
		}
		if err != nil && strings.Contains(err.Error(), "test-value") {
			t.Errorf("%s: the error shows the key", name)
		}
	}
}

func TestEveryProviderCanBeBuilt(t *testing.T) {
	env := map[string]string{"GEMINI_API_KEY": "test-value", "GOOGLE_CLOUD_PROJECT": "demo"}
	cfg, err := config.Load(func(k string) string { return env[k] })
	if err != nil {
		t.Fatal(err)
	}
	for id := range cfg.LLM.Providers {
		cfg.LLM.Active = id
		c, err := New(cfg, &inventory.Inventory{}, nil, time.Now)
		if err != nil || strings.Contains(c.url, "{") {
			t.Errorf("%s: %v", id, err)
		}
	}
}

// On Google Cloud there is no key: the token comes from the metadata server of the service's identity.
func TestGoogleIdentity(t *testing.T) {
	metadata := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Metadata-Flavor", "Google")
		body := "demo"
		if strings.HasSuffix(r.URL.Path, "/token") {
			body = `{"access_token":"short-lived","expires_in":3600,"token_type":"Bearer"}`
		}
		_, _ = io.WriteString(w, body)
	}))
	defer metadata.Close()
	t.Setenv("GCE_METADATA_HOST", strings.TrimPrefix(metadata.URL, "http://"))
	t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", "")
	t.Setenv("HOME", t.TempDir())
	t.Setenv("CLOUDSDK_CONFIG", t.TempDir())
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Authorization"); got != "Bearer short-lived" {
			t.Errorf("Authorization = %q", got)
		}
		_, _ = io.WriteString(w, answer(`{"answer":"Yes"}`))
	}))
	defer model.Close()
	c := client(t, model.URL, 9)
	sign, err := authorize["google_identity"](&config.Config{Project: "demo"})
	if err != nil {
		t.Fatal(err)
	}
	c.auth = sign
	if draft, err := c.Draft(context.Background(), "hi", ask.PageContext{}); err != nil || draft.Answer != "Yes" {
		t.Errorf("%+v %v", draft, err)
	}
}

func TestASlowIdentityDoesNotHoldTheVisitor(t *testing.T) {
	release := make(chan struct{})
	metadata := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		<-release
		w.Header().Set("Metadata-Flavor", "Google")
	}))
	defer metadata.Close()
	defer close(release)
	t.Setenv("GCE_METADATA_HOST", strings.TrimPrefix(metadata.URL, "http://"))
	t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", "")
	t.Setenv("HOME", t.TempDir())
	t.Setenv("CLOUDSDK_CONFIG", t.TempDir())
	sign, err := authorize["google_identity"](&config.Config{Project: "demo", LLM: config.LLM{TimeoutS: 2}})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	began := time.Now()
	if err := sign(httptest.NewRequest(http.MethodPost, "/", nil).WithContext(ctx)); err == nil || time.Since(began) > time.Second {
		t.Errorf("%v after %v", err, time.Since(began))
	}
}
