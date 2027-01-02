// Package config types the declared settings and lays a short list of environment values over them.
package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	declared "github.com/CooLguNxDD/CatPortfolio/server/config"
)

type Config struct {
	HTTP            HTTP              `json:"http"`
	CORS            CORS              `json:"cors"`
	Headers         map[string]string `json:"headers"`
	Cache           []CacheRule       `json:"cache"`
	Limits          []Limit           `json:"limits"`
	LimitClientsMax int               `json:"limit_clients_max"`
	Store           Store             `json:"store"`
	LLM             LLM               `json:"llm"`
	Ask             Ask               `json:"ask"`
	Bake            Bake              `json:"bake"`

	// Set from the environment only: where this copy runs, never tuning.
	Port       int    `json:"-"`
	Project    string `json:"-"`
	APIKey     string `json:"-"`
	StaticDir  string `json:"-"`
	SiteDir    string `json:"-"`
	ContentDir string `json:"-"`
	VisitorDir string `json:"-"`

	Prompt      string          `json:"-"`
	DraftSchema json.RawMessage `json:"-"`
}

type HTTP struct {
	BasePath         string `json:"base_path"`
	MaxBodyBytes     int64  `json:"max_body_bytes"`
	ReadTimeoutS     int    `json:"read_timeout_s"`
	WriteTimeoutS    int    `json:"write_timeout_s"`
	ShutdownTimeoutS int    `json:"shutdown_timeout_s"`
	TrustedProxyHops int    `json:"trusted_proxy_hops"`
}

type CORS struct {
	Origins       []string `json:"origins"`
	Methods       string   `json:"methods"`
	AllowHeaders  string   `json:"allow_headers"`
	ExposeHeaders string   `json:"expose_headers"`
	MaxAgeS       int      `json:"max_age_s"`
}

// CacheRule and Limit apply to the first row whose prefix matches.
type CacheRule struct {
	Prefix string `json:"prefix"`
	Value  string `json:"value"`
}

type Limit struct {
	ID        string  `json:"id"`
	Prefix    string  `json:"prefix"`
	Burst     float64 `json:"burst"`
	PerMinute float64 `json:"per_minute"`
	PerDay    int     `json:"per_day"` // 0: no daily total
}

type Store struct {
	CacheTTLS      int   `json:"cache_ttl_s"`
	CacheMax       int   `json:"cache_max"`
	MaxLayoutBytes int64 `json:"max_layout_bytes"`
}

type LLM struct {
	Active           string              `json:"active"`
	Model            string              `json:"model"`
	Location         string              `json:"location"`
	TimeoutS         int                 `json:"timeout_s"`
	Tries            int                 `json:"tries"`
	DailyCalls       int                 `json:"daily_calls"`
	MaxResponseBytes int64               `json:"max_response_bytes"`
	Generation       map[string]any      `json:"generation"`
	Providers        map[string]Provider `json:"providers"`
}

type Provider struct {
	URL  string `json:"url"`
	Auth string `json:"auth"`
}

type Ask struct {
	QuestionMaxChars   int                 `json:"question_max_chars"`
	AnswerMaxChars     int                 `json:"answer_max_chars"`
	ReasonMaxChars     int                 `json:"reason_max_chars"`
	TankMax            int                 `json:"tank_max"`
	HighlightsMax      int                 `json:"highlights_max"`
	RecommendationsMax int                 `json:"recommendations_max"`
	MinScore           float64             `json:"min_score"`
	FactBlocks         []string            `json:"fact_blocks"`
	Weights            map[string]float64  `json:"weights"`
	StopWords          []string            `json:"stop_words"`
	Synonyms           map[string][]string `json:"synonyms"`
	Intents            []Intent            `json:"intents"`
	Copy               map[string]string   `json:"copy"`
}

// Intent rows are tried in order; ID names a handler in the ask package.
type Intent struct {
	ID      string `json:"id"`
	Pattern string `json:"pattern"`

	Regexp *regexp.Regexp `json:"-"`
}

type Bake struct {
	DailyMax     int    `json:"daily_max"`
	NameMaxChars int    `json:"name_max_chars"`
	SlugMaxChars int    `json:"slug_max_chars"`
	IDChars      int    `json:"id_chars"`
	Audience     string `json:"audience"`
}

// LLMOff is the active value that answers from the data alone.
const LLMOff = "off"

func number(dst *int) func(string) error {
	return func(v string) error {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			return errors.New("must be a whole number")
		}
		*dst = n
		return nil
	}
}

func text(dst *string) func(string) error {
	return func(v string) error { *dst = v; return nil }
}

// env maps each environment name to the setting it replaces. A new override is a new row.
func (c *Config) env() map[string]func(string) error {
	return map[string]func(string) error{
		"PORT":                 number(&c.Port),
		"TRUSTED_PROXY_HOPS":   number(&c.HTTP.TrustedProxyHops), // 1 behind Cloud Run; 0 when callers connect directly
		"GOOGLE_CLOUD_PROJECT": text(&c.Project),
		"GEMINI_API_KEY":       text(&c.APIKey),
		"STATIC_DIR":           text(&c.StaticDir),
		"SITE_DIR":             text(&c.SiteDir),
		"CONTENT_DIR":          text(&c.ContentDir),
		"VISITOR_DIR":          text(&c.VisitorDir),
		"LLM_PROVIDER":         text(&c.LLM.Active),
		"LLM_MODEL":            text(&c.LLM.Model),
		"LLM_LOCATION":         text(&c.LLM.Location),
		"LLM_DAILY_CALLS":      number(&c.LLM.DailyCalls),
		"EXTRA_ORIGINS": func(v string) error {
			c.CORS.Origins = append(c.CORS.Origins, strings.Fields(strings.ReplaceAll(v, ",", " "))...)
			return nil
		},
	}
}

// Load reads the embedded settings and applies the environment through lookup.
func Load(lookup func(string) string) (*Config, error) {
	raw, err := declared.Files.ReadFile("default.json")
	if err != nil {
		return nil, err
	}
	c := &Config{Port: 8080, SiteDir: ".."}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(c); err != nil {
		return nil, fmt.Errorf("default.json: %w", err)
	}
	for name, set := range c.env() {
		v := strings.TrimSpace(lookup(name))
		if v == "" {
			continue
		}
		if err := set(v); err != nil {
			return nil, fmt.Errorf("%s %w", name, err) // never print the value: one of these is a key
		}
	}
	for i := range c.Ask.Intents {
		re, err := regexp.Compile(c.Ask.Intents[i].Pattern)
		if err != nil {
			return nil, fmt.Errorf("intent %s: %w", c.Ask.Intents[i].ID, err)
		}
		c.Ask.Intents[i].Regexp = re
	}
	if _, known := c.LLM.Providers[c.LLM.Active]; !known && c.LLM.Active != LLMOff {
		return nil, fmt.Errorf("LLM_PROVIDER %q is not in llm.providers", c.LLM.Active)
	}
	prompt, err := declared.Files.ReadFile("ask.prompt.md")
	if err != nil {
		return nil, err
	}
	c.Prompt = string(prompt)
	if c.DraftSchema, err = declared.Files.ReadFile("draft.schema.json"); err != nil {
		return nil, err
	}
	return c, nil
}
