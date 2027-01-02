package httpapi

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/CooLguNxDD/CatPortfolio/server/internal/ask"
)

// runGraph is the call src/api/harness.ts makes. session_id and force_execute belong to the older
// backend's agent loop; they are accepted so the site needs no change, and not used or stored.
type runGraph struct {
	UserMessage  string `json:"user_message" jsonschema:"the visitor's question"`
	SessionID    string `json:"session_id,omitempty" jsonschema:"accepted for older clients, not used"`
	ForceExecute bool   `json:"force_execute,omitempty" jsonschema:"accepted for older clients, not used"`
}

// mcp serves the one public tool over Streamable HTTP. Stateless, so any instance can answer any request.
func (s *Server) mcp() http.Handler {
	server := mcp.NewServer(&mcp.Implementation{Name: "catportfolio", Version: "1.0.0"}, nil)
	mcp.AddTool(server, &mcp.Tool{Name: "run_graph", Description: "Ask a question about this portfolio."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in runGraph) (*mcp.CallToolResult, any, error) {
			started := s.Now()
			env, trace := ask.Answer(ctx, s.Ask, in.UserMessage)
			fields := []any{"intent", trace.Intent, "by_model", trace.ByModel, "ms", s.Now().Sub(started).Milliseconds()}
			for name, err := range map[string]error{"model_error": trace.DraftError, "save_error": trace.SaveError} {
				if err != nil {
					fields = append(fields, name, err.Error())
				}
			}
			s.Log.Info("ask", fields...) // never the question
			body, err := json.Marshal(env)
			if err != nil {
				return nil, nil, err
			}
			return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(body)}}}, nil, nil
		})
	return mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server },
		&mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true, MaxRequestBodyBytes: s.Config.HTTP.MaxBodyBytes})
}
