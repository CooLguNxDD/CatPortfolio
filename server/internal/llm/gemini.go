// Package llm asks a Gemini model for a draft answer over plain HTTPS. It is the only outbound caller in
// the backend. Providers are rows in config llm.providers; auth is a key into the authorize map.
package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"

	"github.com/CooLguNxDD/CatPortfolio/server/internal/ask"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/inventory"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/limit"
)

const googleScope = "https://www.googleapis.com/auth/cloud-platform"

// ErrDailyLimit means today's paid calls are used up; the caller answers from the data.
var ErrDailyLimit = errors.New("daily model limit reached")

type Client struct {
	cfg    *config.LLM
	schema json.RawMessage
	system string
	url    string
	http   *http.Client
	auth   func(*http.Request) error
	daily  *limit.Daily
}

// authorize makes the function that signs a request, per kind of provider.
var authorize = map[string]func(cfg *config.Config) (func(*http.Request) error, error){
	"google_identity": func(cfg *config.Config) (func(*http.Request) error, error) {
		if cfg.Project == "" {
			return nil, errors.New("GOOGLE_CLOUD_PROJECT is not set")
		}
		var mu sync.Mutex
		var source oauth2.TokenSource
		fetch := func() (*oauth2.Token, error) {
			mu.Lock()
			defer mu.Unlock()
			if source == nil { // first use, so a start never waits for the identity server
				// Not the request's context: the source outlives it. The client's timeout bounds each refresh.
				ctx := context.WithValue(context.Background(), oauth2.HTTPClient, &http.Client{Timeout: time.Duration(cfg.LLM.TimeoutS) * time.Second})
				creds, err := google.FindDefaultCredentials(ctx, googleScope)
				if err != nil {
					return nil, errors.New("no Google identity available")
				}
				source = creds.TokenSource
			}
			token, err := source.Token()
			if err != nil {
				return nil, errors.New("no Google access token available")
			}
			return token, nil
		}
		type result struct {
			token *oauth2.Token
			err   error
		}
		return func(r *http.Request) error {
			// The refresh is shared, the wait is not: a visitor stops waiting when their own time is up.
			// The daily limit is taken before this, so it also bounds how many can wait here.
			done := make(chan result, 1)
			go func() {
				token, err := fetch()
				done <- result{token, err}
			}()
			select {
			case <-r.Context().Done():
				return errors.New("the Google access token took too long")
			case got := <-done:
				if got.err != nil {
					return got.err
				}
				got.token.SetAuthHeader(r)
				return nil
			}
		}, nil
	},
	"api_key": func(cfg *config.Config) (func(*http.Request) error, error) {
		if cfg.APIKey == "" {
			return nil, errors.New("GEMINI_API_KEY is not set")
		}
		return func(r *http.Request) error { r.Header.Set("x-goog-api-key", cfg.APIKey); return nil }, nil
	},
}

// New builds the client for the active provider.
func New(cfg *config.Config, inv *inventory.Inventory, ledger limit.Ledger, now func() time.Time) (*Client, error) {
	provider := cfg.LLM.Providers[cfg.LLM.Active]
	makeAuth, ok := authorize[provider.Auth]
	if !ok {
		return nil, fmt.Errorf("provider %s: unknown auth %q", cfg.LLM.Active, provider.Auth)
	}
	auth, err := makeAuth(cfg)
	if err != nil {
		return nil, err
	}
	projects, err := json.Marshal(inv.Projects)
	if err != nil {
		return nil, err
	}
	facts, err := json.Marshal(inv.Facts(cfg.Ask.FactBlocks))
	if err != nil {
		return nil, err
	}
	return &Client{
		cfg:    &cfg.LLM,
		schema: cfg.DraftSchema,
		system: strings.NewReplacer("{projects}", string(projects), "{facts}", string(facts)).Replace(cfg.Prompt),
		url: strings.NewReplacer(
			"{project}", url.PathEscape(cfg.Project),
			"{location}", url.PathEscape(cfg.LLM.Location),
			"{model}", url.PathEscape(cfg.LLM.Model),
		).Replace(provider.URL),
		// A redirect would carry the credential to another host.
		http: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		auth: auth, daily: limit.NewDaily("model", cfg.LLM.DailyCalls, ledger, now),
	}, nil
}

type part struct {
	Text    string `json:"text"`
	Thought bool   `json:"thought,omitempty"`
}

type message struct {
	Role  string `json:"role,omitempty"`
	Parts []part `json:"parts"`
}

type reply struct {
	Candidates []struct {
		Content message `json:"content"`
	} `json:"candidates"`
}

// Draft asks the model once, and once more after a passing failure.
func (c *Client) Draft(ctx context.Context, question string, page ask.PageContext) (ask.Draft, error) {
	ctx, cancel := context.WithTimeout(ctx, time.Duration(c.cfg.TimeoutS)*time.Second)
	defer cancel()

	generation := map[string]any{"responseMimeType": "application/json", "responseSchema": c.schema}
	for k, v := range c.cfg.Generation {
		generation[k] = v
	}
	visitor, err := json.Marshal(map[string]any{"question": question, "view": page.View, "projects_on_screen": page.TankSlugs})
	if err != nil {
		return ask.Draft{}, err
	}
	body, err := json.Marshal(map[string]any{
		"systemInstruction": message{Parts: []part{{Text: c.system}}},
		"contents":          []message{{Role: "user", Parts: []part{{Text: string(visitor)}}}},
		"generationConfig":  generation,
	})
	if err != nil {
		return ask.Draft{}, err
	}

	var draft ask.Draft
	for range max(1, c.cfg.Tries) {
		if !c.daily.Take() {
			return ask.Draft{}, errors.Join(ErrDailyLimit, err)
		}
		var again bool
		if draft, again, err = c.call(ctx, body); err == nil || !again {
			break
		}
	}
	return draft, err
}

func (c *Client) call(ctx context.Context, body []byte) (draft ask.Draft, again bool, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.url, bytes.NewReader(body))
	if err != nil {
		return draft, false, errors.New("model address is not valid")
	}
	req.Header.Set("Content-Type", "application/json")
	if err := c.auth(req); err != nil {
		return draft, false, err
	}
	res, err := c.http.Do(req)
	if err != nil {
		return draft, ctx.Err() == nil, errors.New("model could not be reached")
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, c.cfg.MaxResponseBytes))
	if err != nil {
		return draft, ctx.Err() == nil, errors.New("model answer was cut off")
	}
	if res.StatusCode != http.StatusOK {
		passing := res.StatusCode == http.StatusTooManyRequests || res.StatusCode >= http.StatusInternalServerError
		return draft, passing, fmt.Errorf("model answered HTTP %d", res.StatusCode)
	}
	var out reply
	if err := json.Unmarshal(raw, &out); err != nil || len(out.Candidates) == 0 {
		return draft, true, errors.New("model gave no answer")
	}
	var text strings.Builder
	for _, p := range out.Candidates[0].Content.Parts {
		if !p.Thought {
			text.WriteString(p.Text)
		}
	}
	if err := json.Unmarshal([]byte(text.String()), &draft); err != nil {
		return ask.Draft{}, true, errors.New("model answer did not have the asked shape")
	}
	return draft, false, nil
}
