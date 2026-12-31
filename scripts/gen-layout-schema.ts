// src/content/schema.ts (Zod) is authored; server/contract/layout.schema.json is generated.
// The Go backend validates every stored layout against it before serving.
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { zodToJsonSchema } from "zod-to-json-schema"
import { LayoutSchema } from "../src/content/schema.js"

/** Input side of the schema: a stored layout may omit fields that carry a default. */
export function serializeLayoutSchema(): string {
  const schema = zodToJsonSchema(LayoutSchema, {
    effectStrategy: "input",
    pipeStrategy: "input",
    // Zod strips unknown keys, so an extra key must not make a stored layout invalid here either.
    removeAdditionalStrategy: "strict",
  })
  return JSON.stringify(schema, null, 2) + "\n"
}

function main() {
  const target = resolve(import.meta.dirname, "..", "server/contract/layout.schema.json")
  const output = serializeLayoutSchema()
  if (!process.argv.includes("--check")) {
    writeFileSync(target, output)
    process.stdout.write("✓ Wrote server/contract/layout.schema.json\n")
    return
  }
  let committed = ""
  try { committed = readFileSync(target, "utf8").replace(/\r\n/g, "\n") } catch { /* missing is stale */ }
  if (committed !== output) {
    throw new Error("server/contract/layout.schema.json is missing or stale. Run npm run gen:layout-schema.")
  }
  process.stdout.write("✓ layout.schema.json is in sync with src/content/schema.ts\n")
}
if (process.argv[1]?.replace(/\\/g, "/").endsWith("gen-layout-schema.ts")) {
  try { main() } catch (error) {
    console.error(error instanceof Error ? error.message : "Layout schema generation failed")
    process.exitCode = 1
  }
}
