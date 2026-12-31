// Package content holds projects the backend knows about that are not in the default tank.
package content

import _ "embed"

//go:embed catalog.json
var Catalog []byte
