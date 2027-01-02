// Package config holds the backend's declared data: tuning, wording, prompt and answer schema.
package config

import "embed"

//go:embed default.json ask.prompt.md draft.schema.json
var Files embed.FS
