package httpapi

import (
	"compress/gzip"
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/CooLguNxDD/CatPortfolio/server/contract"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/ask"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/inventory"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/store"
)

func start(t *testing.T, log io.Writer, env ...string) (*httptest.Server, *config.Config) {
	t.Helper()
	cfg, err := config.Load(func(k string) string {
		for _, row := range env {
			if v, ok := strings.CutPrefix(row, k+"="); ok {
				return v
			}
		}
		return ""
	})
	if err != nil {
		t.Fatal(err)
	}
	cfg.StaticDir, cfg.ContentDir, cfg.VisitorDir = t.TempDir(), t.TempDir(), t.TempDir()
	layout, err := os.ReadFile("../../../src/content/layout.json")
	if err != nil {
		t.Fatal(err)
	}
	for path, body := range map[string]string{
		filepath.Join(cfg.StaticDir, "index.html"):                "<html>app</html>",
		filepath.Join(cfg.StaticDir, "assets/a.js"):               "plain",
		filepath.Join(cfg.StaticDir, "config.json"):               "top file",
		filepath.Join(cfg.ContentDir, "layouts/acme_1.json"):      string(layout),
		filepath.Join(cfg.ContentDir, "layouts/bad_1.json"):       "{}",
		filepath.Join(cfg.ContentDir, "status/agent-status.json"): `{"activity":{"job_id":"j1","status":"running","updated_at":null,"applicant":"private"}}`,
	} {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	zipped, err := os.Create(filepath.Join(cfg.StaticDir, "assets/a.js.gz"))
	if err != nil {
		t.Fatal(err)
	}
	gz := gzip.NewWriter(zipped)
	_, _ = gz.Write([]byte("zipped"))
	if gz.Close() != nil || zipped.Close() != nil {
		t.Fatal("gzip")
	}
	inv, err := inventory.New(layout)
	if err != nil {
		t.Fatal(err)
	}
	stored, err := store.New(cfg, contract.LayoutSchema, time.Now)
	if err != nil {
		t.Fatal(err)
	}
	s := &Server{Config: cfg, Store: stored, Now: time.Now, Log: slog.New(slog.NewJSONHandler(log, nil)),
		Ask: ask.Deps{Config: cfg, Inventory: inv, Saver: stored, Now: time.Now, NewID: func(n int) string { return strings.Repeat("a", n) }}}
	srv := httptest.NewServer(s.Handler())
	t.Cleanup(srv.Close)
	return srv, cfg
}

func TestRoutes(t *testing.T) {
	srv, _ := start(t, io.Discard)
	web := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	const page = "<html>app</html>"
	for _, c := range []struct {
		method, path string
		status       int
		body, cache  string
	}{
		{"GET", "/api/health", 200, `"ok":true`, "no-store"},
		{"GET", apiRoot + "/layout", 200, `"blocks"`, "no-store"},
		{"GET", apiRoot + "/layout/acme_1", 200, `"blocks"`, "no-store"},
		{"GET", apiRoot + "/layout/nope", 404, "not_found", "no-store"},
		{"GET", apiRoot + "/layout/UPPER", 400, "invalid_id", "no-store"},
		{"GET", apiRoot + "/layout/bad_1", 502, "layout_unavailable", "no-store"},
		{"GET", apiRoot + "/agent-status", 200, `{"activity":{"job_id":"j1","status":"running","updated_at":null}}`, "no-store"},
		{"GET", apiRoot + "/agent-status?job_id=other", 200, `{"activity":null}`, "no-store"},
		{"GET", "/api/admin", 404, "not_found", "no-store"},
		{"GET", "/", 301, "", ""},
		{"GET", "/CatPortfolio?j=acme_1", 301, "", ""},
		{"GET", "/CatPortfolio/", 200, page, "no-cache"},
		{"GET", "/CatPortfolio/pipeline", 200, page, "no-cache"},
		{"GET", "/CatPortfolio/assets/a.js", 200, "plain", "public, max-age=31536000, immutable"},
		{"GET", "/CatPortfolio/assets/missing.js", 404, "", ""},
		{"GET", "/CatPortfolio/assets/../../config.json", 307, "", ""}, // cleaned to a path outside the site
		{"GET", "/etc/passwd", 404, "", ""},
		{"POST", "/CatPortfolio/", 405, "", ""},
	} {
		req, err := http.NewRequest(c.method, srv.URL+c.path, nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Accept-Encoding", "identity")
		res, err := web.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if (c.status != 0 && res.StatusCode != c.status) || !strings.Contains(string(body), c.body) || (c.cache != "" && res.Header.Get("Cache-Control") != c.cache) {
			t.Errorf("%s %s: %d %q %q", c.method, c.path, res.StatusCode, res.Header.Get("Cache-Control"), body)
		}
		if strings.Contains(string(body), "top file") {
			t.Errorf("%s: gave a file from outside its path", c.path)
		}
		if res.Header.Get("X-Content-Type-Options") != "nosniff" || res.Header.Get("Content-Security-Policy") == "" {
			t.Errorf("%s: security headers missing", c.path)
		}
	}
}

func TestZippedFile(t *testing.T) {
	srv, _ := start(t, io.Discard)
	res, err := http.Get(srv.URL + "/CatPortfolio/assets/a.js") // Go's client asks for gzip and unpacks it
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	if string(body) != "zipped" || !strings.Contains(res.Header.Get("Content-Type"), "javascript") {
		t.Errorf("%q %q", body, res.Header.Get("Content-Type"))
	}
}

func TestCORS(t *testing.T) {
	srv, cfg := start(t, io.Discard)
	for origin, want := range map[string]string{cfg.CORS.Origins[0]: cfg.CORS.Origins[0], "https://github.com": "", "": ""} {
		req, _ := http.NewRequest(http.MethodOptions, srv.URL+"/mcp", nil)
		req.Header.Set("Origin", origin)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if got := res.Header.Get("Access-Control-Allow-Origin"); got != want || res.StatusCode != http.StatusNoContent {
			t.Errorf("%q: %q %d", origin, got, res.StatusCode)
		}
	}
}

// A caller cannot dodge the limit by writing its own X-Forwarded-For entries.
func TestRateLimitUsesTheProxysEntry(t *testing.T) {
	srv, cfg := start(t, io.Discard, "TRUSTED_PROXY_HOPS=1")
	status := func(forwarded string) *http.Response {
		req, _ := http.NewRequest(http.MethodPost, srv.URL+"/mcp", strings.NewReader("{}"))
		req.Header.Set("X-Forwarded-For", forwarded)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res
	}
	for i := range int(cfg.Limits[0].Burst) {
		if status("fe80::"+strconv.Itoa(i)+", 2001:db8::"+strconv.Itoa(i)).StatusCode == http.StatusTooManyRequests {
			t.Fatalf("limited after %d", i)
		}
	}
	if res := status("2001:db8::ff, 2001:db8::a7"); res.StatusCode != http.StatusTooManyRequests || res.Header.Get("Retry-After") == "" {
		t.Errorf("same client: %d", res.StatusCode)
	}
	if status("fd00::a8").StatusCode == http.StatusTooManyRequests {
		t.Error("another client was limited")
	}
}

// The whole path with a real MCP client: ask for a tailored view, then open its share link.
func TestAskOverMCP(t *testing.T) {
	var log strings.Builder
	srv, _ := start(t, &log)
	ctx := context.Background()
	session, err := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil).
		Connect(ctx, &mcp.StreamableClientTransport{Endpoint: srv.URL + "/mcp"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()
	res, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "run_graph", Arguments: map[string]any{
		"user_message": "Bake a portfolio for an AI Developer role at DummyAI Labs", "session_id": "s", "force_execute": true}})
	if err != nil || res.IsError {
		t.Fatalf("%v %+v", err, res)
	}
	const id = "dummyai_labs_ai_developer_aaaaaaaaaaaa"
	if text := res.Content[0].(*mcp.TextContent).Text; !strings.Contains(text, `"short_id":"`+id+`"`) {
		t.Errorf("%s", text)
	}
	opened, err := http.Get(srv.URL + apiRoot + "/layout/" + id)
	if err != nil {
		t.Fatal(err)
	}
	opened.Body.Close()
	if opened.StatusCode != http.StatusOK {
		t.Errorf("share link: %d", opened.StatusCode)
	}
	if strings.Contains(log.String(), "DummyAI") || !strings.Contains(log.String(), `"intent":"bake"`) {
		t.Errorf("log: %s", log.String())
	}
}

// Without a proxy in front, the header is the caller's own word and counts for nothing.
func TestRateLimitWithoutAProxy(t *testing.T) {
	srv, cfg := start(t, io.Discard)
	for i := range int(cfg.Limits[0].Burst) + 1 {
		req, _ := http.NewRequest(http.MethodPost, srv.URL+"/mcp", strings.NewReader("{}"))
		req.Header.Set("X-Forwarded-For", "fd"+strconv.Itoa(10+i)+"::1")
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if limited := res.StatusCode == http.StatusTooManyRequests; limited != (i == int(cfg.Limits[0].Burst)) {
			t.Fatalf("request %d: %d", i, res.StatusCode)
		}
	}
}

func TestAcceptsGzip(t *testing.T) {
	for header, want := range map[string]bool{
		"gzip, deflate, br": true, "GZIP;q=0.5": true, "br;q=1, gzip ; q=1.0": true, "*": false,
		"": false, "identity": false, "gzip;q=0, identity;q=1": false, "gzip; q=0.000": false, "gzip;q=x": false, "not-gzip": false,
	} {
		if got := acceptsGzip(header); got != want {
			t.Errorf("%q: %v", header, got)
		}
	}
}
