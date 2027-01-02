// Package httpapi is the wiring layer: the public REST routes, the MCP endpoint the chat panel uses, and
// the built site, all on one origin.
package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"math"
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/CooLguNxDD/CatPortfolio/server/internal/ask"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/config"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/limit"
	"github.com/CooLguNxDD/CatPortfolio/server/internal/store"
)

type Server struct {
	Config *config.Config
	Store  *store.Store
	Ask    ask.Deps
	Log    *slog.Logger
	Now    func() time.Time
}

const (
	apiRoot     = "/api/portfolio/public"
	ipv6Network = 64
)

// Handler builds the routes. The REST paths are the ones src/content/loadLayout.ts and
// src/api/agentStatus.ts call. Paths ending in z are reserved on Cloud Run, hence /api/health.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		s.json(w, http.StatusOK, map[string]any{"ok": true})
	})
	mux.HandleFunc("GET "+apiRoot+"/layout", func(w http.ResponseWriter, _ *http.Request) {
		s.json(w, http.StatusOK, s.Ask.Inventory.Layout())
	})
	mux.HandleFunc("GET "+apiRoot+"/layout/{id}", s.layout)
	mux.HandleFunc("GET "+apiRoot+"/agent-status", s.agentStatus)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) { s.fail(w, http.StatusNotFound, "not_found") })
	mux.Handle("/mcp", s.mcp())
	mux.Handle("/", s.site())
	return s.guard(mux)
}

func (s *Server) json(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		s.Log.Warn("response was cut off", "error", err.Error())
	}
}

func (s *Server) fail(w http.ResponseWriter, status int, code string) {
	s.json(w, status, map[string]string{"error": code})
}

func (s *Server) layout(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !store.ValidID(id) {
		s.fail(w, http.StatusBadRequest, "invalid_id")
		return
	}
	body, err := s.Store.Layout(id)
	if errors.Is(err, store.ErrNotFound) {
		s.fail(w, http.StatusNotFound, "not_found")
		return
	}
	if err != nil {
		s.Log.Error("stored layout could not be served", "id", id, "error", err.Error())
		s.fail(w, http.StatusBadGateway, "layout_unavailable")
		return
	}
	s.json(w, http.StatusOK, json.RawMessage(body))
}

func (s *Server) agentStatus(w http.ResponseWriter, r *http.Request) {
	var doc struct {
		Activity *struct {
			JobID     string  `json:"job_id"`
			Status    string  `json:"status"`
			UpdatedAt *string `json:"updated_at"`
		} `json:"activity"`
	}
	body, err := s.Store.Status()
	if err == nil && body != nil {
		err = json.Unmarshal(body, &doc) // only the three public fields survive
	}
	if err != nil {
		s.Log.Error("agent status could not be served", "error", err.Error())
		s.fail(w, http.StatusBadGateway, "status_unavailable")
		return
	}
	if want := r.URL.Query().Get("job_id"); want != "" && doc.Activity != nil && doc.Activity.JobID != want {
		doc.Activity = nil
	}
	s.json(w, http.StatusOK, doc)
}

// guard wraps every route: security headers, CORS for the allowed origins, body size and rate limits.
func (s *Server) guard(next http.Handler) http.Handler {
	type rule struct {
		prefix  string
		clients *limit.Clients
	}
	var rules []rule
	for _, l := range s.Config.Limits {
		rules = append(rules, rule{l.Prefix, limit.NewClients(l.Burst, l.PerMinute, l.PerDay, s.Config.LimitClientsMax, s.Now)})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for name, value := range s.Config.Headers {
			w.Header().Set(name, value)
		}
		s.cors(w, r)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if i := slices.IndexFunc(rules, func(l rule) bool { return strings.HasPrefix(r.URL.Path, l.prefix) }); i >= 0 {
			if ok, wait := rules[i].clients.Take(s.client(r)); !ok {
				seconds := strconv.Itoa(int(math.Ceil(wait.Seconds())))
				w.Header().Set("Retry-After", seconds)
				// The chat panel reads the wait from this text (parseRateLimit in src/api/harness.ts).
				http.Error(w, strings.ReplaceAll(s.Config.Ask.Copy["rate_limited"], "{seconds}", seconds), http.StatusTooManyRequests)
				return
			}
		}
		r.Body = http.MaxBytesReader(w, r.Body, s.Config.HTTP.MaxBodyBytes)
		next.ServeHTTP(w, r)
	})
}

func (s *Server) cors(w http.ResponseWriter, r *http.Request) {
	w.Header().Add("Vary", "Origin")
	origin := r.Header.Get("Origin")
	if !slices.Contains(s.Config.CORS.Origins, origin) {
		return
	}
	h, c := w.Header(), s.Config.CORS
	h.Set("Access-Control-Allow-Origin", origin)
	h.Set("Access-Control-Allow-Methods", c.Methods)
	h.Set("Access-Control-Allow-Headers", c.AllowHeaders)
	h.Set("Access-Control-Expose-Headers", c.ExposeHeaders)
	h.Set("Access-Control-Max-Age", strconv.Itoa(c.MaxAgeS))
}

// client names the caller for the rate limit. Each trusted proxy appends the address it saw to
// X-Forwarded-For, so only the entries it added count; anything further left can be made up.
func (s *Server) client(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	seen := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	i := len(seen) - s.Config.HTTP.TrustedProxyHops
	if i >= 0 && i < len(seen) {
		if _, err := netip.ParseAddr(strings.TrimSpace(seen[i])); err == nil {
			host = strings.TrimSpace(seen[i])
		}
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	addr = addr.Unmap().WithZone("")
	if addr.Is4() {
		return addr.String()
	}
	// One IPv6 connection owns a whole /64, so the /64 is the caller.
	network, err := addr.Prefix(ipv6Network)
	if err != nil {
		return host
	}
	return network.String()
}
