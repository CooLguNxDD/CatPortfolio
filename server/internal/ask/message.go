// Package ask turns one visitor question into the answer envelope the site's chat panel reads. Pure:
// the model, the store and the clock come in through Deps.
package ask

import (
	"encoding/json"
	"strings"
	"unicode/utf8"
)

// The chat panel wraps a question as src/api/instructions.ts and askDirective (ChatPanel.tsx) do.
// contract/ask-message.txt is a real one; a change there fails tests on both sides.
const (
	questionMark  = "Visitor Question: "
	directiveMark = "\n\n[System: CatPortfolio ask turn"
	contextMark   = "Page context: "
)

// PageContext is the page skeleton the browser sends. It is outside input: every slug is looked up and
// every count is capped before use.
type PageContext struct {
	View       string `json:"view"`
	BlockIndex []struct {
		ID   string `json:"id"`
		Type string `json:"type"`
	} `json:"block_index"`
	TankSlugs []string `json:"tank_slugs"`
	TimeSpan  *Span    `json:"time_span"`
	AddSlugs  []string `json:"add_slugs"`
}

type Span struct {
	Min float64 `json:"min"`
	Max float64 `json:"max"`
}

// ParseMessage splits a chat message into the question and the page context. A message without the
// wrapping (another MCP client) is all question.
func ParseMessage(message string, maxChars int) (string, PageContext) {
	var ctx PageContext
	question := strings.ReplaceAll(message, "\r\n", "\n")
	if _, after, ok := strings.Cut(question, questionMark); ok {
		question = after
	}
	if i := strings.LastIndex(question, directiveMark); i >= 0 {
		if _, raw, ok := strings.Cut(question[i:], contextMark); ok {
			// The JSON is followed by the directive's closing bracket, so decode one value only.
			// A context that does not parse leaves the zero value: the answer still works.
			if json.NewDecoder(strings.NewReader(raw)).Decode(&ctx) != nil {
				ctx = PageContext{}
			}
		}
		question = question[:i]
	}
	return clip(strings.TrimSpace(question), maxChars), ctx
}

// clip shortens to at most n characters without cutting one in half.
func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return strings.TrimSpace(string([]rune(s)[:n]))
}
