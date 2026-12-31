import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { compileVisuals, motionCss, serializeVisuals } from "../compile-visuals"

const source = readFileSync("design/visuals.yaml", "utf8")

describe("compile-visuals", () => {
  it("the committed snapshot and motion tokens match the source", () => {
    const content = compileVisuals(source)
    expect(readFileSync("src/content/visuals.json", "utf8").replace(/\r\n/g, "\n")).toBe(serializeVisuals(content))
    expect(readFileSync("src/styles/motion.css", "utf8").replace(/\r\n/g, "\n")).toBe(motionCss(content))
  })

  it.each([
    ["an unknown key", (s: string) => s.replace("motion:", "colour: red\nmotion:")],
    ["a missing motion token", (s: string) => s.replace(/^ {2}drift:.*$/m, "")],
    ["an unknown scene kind", (s: string) => s.replace(/kind: \w+/, "kind: volcano")],
  ])("rejects %s", (_, damage) => {
    const damaged = damage(source)
    expect(damaged).not.toBe(source)
    expect(() => compileVisuals(damaged)).toThrow()
  })
})
