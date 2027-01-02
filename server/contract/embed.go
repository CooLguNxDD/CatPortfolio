// Package contract holds the files shared with the browser. layout.schema.json is generated from
// src/content/schema.ts (npm run gen:layout-schema); never edit it by hand.
package contract

import _ "embed"

//go:embed layout.schema.json
var LayoutSchema []byte
