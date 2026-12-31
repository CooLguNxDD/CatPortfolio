package httpapi

import (
	"errors"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
)

// site serves the built single page app under the base path. A path without a file extension is a page of
// the app, so it gets index.html; a missing file is a plain 404.
func (s *Server) site() http.Handler {
	base := s.Config.HTTP.BasePath
	if s.Config.StaticDir == "" { // API only, for a site that is hosted elsewhere
		return http.NotFoundHandler()
	}
	files := os.DirFS(s.Config.StaticDir)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		rest, inside := strings.CutPrefix(r.URL.Path, base)
		if !inside {
			if r.URL.Path != "/" && r.URL.Path != strings.TrimSuffix(base, "/") {
				http.NotFound(w, r)
				return
			}
			target := base
			if r.URL.RawQuery != "" {
				target += "?" + r.URL.RawQuery
			}
			http.Redirect(w, r, target, http.StatusMovedPermanently)
			return
		}
		name := strings.TrimPrefix(path.Clean("/"+rest), "/")
		if name == "" || path.Ext(name) == "" {
			name = "index.html"
		}
		s.file(w, r, files, name)
	})
}

func (s *Server) file(w http.ResponseWriter, r *http.Request, files fs.FS, name string) {
	info, err := fs.Stat(files, name)
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, fs.ErrInvalid) || (err == nil && info.IsDir()) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		s.Log.Error("site file could not be read", "file", name)
		http.Error(w, "unavailable", http.StatusInternalServerError)
		return
	}
	for _, rule := range s.Config.Cache {
		if strings.HasPrefix(name, rule.Prefix) {
			w.Header().Set("Cache-Control", rule.Value)
			break
		}
	}
	if kind := mime.TypeByExtension(path.Ext(name)); kind != "" {
		w.Header().Set("Content-Type", kind)
	}
	// The image build writes a .gz beside each text file. A range request needs the plain bytes.
	w.Header().Add("Vary", "Accept-Encoding")
	if acceptsGzip(r.Header.Get("Accept-Encoding")) && r.Header.Get("Range") == "" {
		if _, err := fs.Stat(files, name+".gz"); err == nil {
			w.Header().Set("Content-Encoding", "gzip")
			name += ".gz"
		}
	}
	http.ServeFileFS(w, r, files, name)
}

// acceptsGzip reads an Accept-Encoding header: gzip must be named, and not with quality 0.
func acceptsGzip(header string) bool {
	for _, item := range strings.Split(header, ",") {
		name, params, _ := strings.Cut(item, ";")
		if !strings.EqualFold(strings.TrimSpace(name), "gzip") {
			continue
		}
		quality, named := strings.CutPrefix(strings.ToLower(strings.TrimSpace(params)), "q=")
		if !named {
			return true
		}
		q, err := strconv.ParseFloat(strings.TrimSpace(quality), 64)
		return err == nil && q > 0
	}
	return false
}
