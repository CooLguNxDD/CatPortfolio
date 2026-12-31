// design/visuals.yaml is authored; src/content/visuals.json and src/styles/motion.css are generated.
import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { parse } from "yaml"
import { VisualsSchema, type Visuals } from "../src/content/visualsSchema.js"

export function compileVisuals(source: string): Visuals {
  return VisualsSchema.parse(parse(source))
}

export function serializeVisuals(content: Visuals): string {
  return JSON.stringify(content, null, 2) + "\n"
}

/** Motion tokens as CSS variables: `--mo-<name>` durations, eases, stagger and travel. */
export function motionCss({ motion: m }: Visuals): string {
  const ms = (units: number) => `${units * m.unitMs}ms`
  const vars: [string, string][] = [
    ["micro", ms(m.micro)],
    ["enter", ms(m.enter)],
    ["hero", ms(m.hero)],
    ["flow", ms(m.flow)],
    ["drift", ms(m.drift)],
    ["stagger", `${m.staggerMs}ms`],
    ["travel", `${m.travelPx}px`],
    ["ease-out", `cubic-bezier(${m.easeOut.join(", ")})`],
    ["ease-in-out", `cubic-bezier(${m.easeInOut.join(", ")})`],
  ]
  const body = vars.map(([name, value]) => `  --mo-${name}: ${value};`).join("\n")
  return `/* Generated from design/visuals.yaml by npm run compile:visuals. Do not edit. */\n:root {\n${body}\n}\n`
}

function main() {
  const root = resolve(import.meta.dirname, "..")
  const content = compileVisuals(readFileSync(resolve(root, "design/visuals.yaml"), "utf8"))
  const outputs: [string, string][] = [
    ["src/content/visuals.json", serializeVisuals(content)],
    ["src/styles/motion.css", motionCss(content)],
  ]
  const check = process.argv.includes("--check")
  for (const [file, output] of outputs) {
    const target = resolve(root, file)
    if (!check) {
      writeFileSync(target, output)
      process.stdout.write(`✓ Wrote ${file}\n`)
      continue
    }
    let committed = ""
    try { committed = readFileSync(target, "utf8").replace(/\r\n/g, "\n") } catch { /* missing is stale */ }
    if (committed !== output) throw new Error(`${file} is missing or stale. Run npm run compile:visuals.`)
    process.stdout.write(`✓ ${file} is in sync with design/visuals.yaml\n`)
  }
}
if (process.argv[1]?.replace(/\\/g, "/").endsWith("compile-visuals.ts")) {
  try { main() } catch (error) {
    console.error(error instanceof Error ? error.message : "Visuals compilation failed")
    process.exitCode = 1
  }
}
