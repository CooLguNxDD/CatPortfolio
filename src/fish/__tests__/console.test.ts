import { describe, expect, it } from "vitest"

import { depthBands } from "@/fish/bathymetry"
import { complete, parse, yearWord } from "@/fish/console/commands"
import { AIR_ROWS, consoleScene, turned } from "@/fish/console/scene"
import { TANK_ENVIRONMENTS } from "@/fish/env/environments"
import { contrast, hudPalette } from "@/fish/env/hud"

const PLACES = Object.entries(TANK_ENVIRONMENTS)
const CASES = PLACES.flatMap(([id, env]) => (["day", "night"] as const).map((phase) => ({ id, env, phase })))

describe("interface colours from the environment", () => {
  it.each(CASES)("$id by $phase reads well", ({ env, phase }) => {
    const c = hudPalette(env, phase)
    for (const ground of [c.bg, c.card]) {
      expect(contrast(c.fg, ground)).toBeGreaterThanOrEqual(7)
      expect(contrast(c.dim, ground)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(c.accent, ground)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("gives every environment its own accent", () => {
    expect(new Set(PLACES.map(([, env]) => hudPalette(env, "day").accent)).size).toBe(PLACES.length)
  })
})

describe("the aquarium as text", () => {
  const input = { cols: 52, rows: 11, food: [{ at: 0.5, born: 11 }] }

  it.each(CASES)("draws $id by $phase inside its window, the same every time", ({ env, phase }) => {
    for (const t of [0, 12, 345.6]) {
      const scene = { ...input, spec: env.hud, t, night: phase === "night" }
      const cells = consoleScene(scene)
      expect(consoleScene(scene)).toEqual(cells)
      expect(cells.every((c) => c.x >= 0 && c.x < input.cols && c.y >= 0 && c.y < input.rows && [...c.ch].length === 1)).toBe(true)
      const seen = new Set(cells.map((c) => c.tone))
      for (const tone of ["cat", "crest", "plant", "floor"]) expect(seen).toContain(tone)
      expect(cells.filter((c) => c.tone === "fish").every((c) => c.y >= AIR_ROWS)).toBe(true)
    }
  })

  it("turns a swimmer around", () => expect(turned("><(((o>")).toBe("<o)))><"))
})

describe("console commands", () => {
  it.each([
    ["env kelp", { id: "env", arg: "kelp" }],
    ["  ENV  Ab ", { id: "env", arg: "abyss" }],
    ["l n", { id: "light", arg: "night" }],
    ["sonar", { id: "sonar", arg: "" }],
    ["feed the fish", { id: "feed", arg: "" }],
    ["ask What did you ship?", { id: "ask", arg: "What did you ship?" }],
  ])("reads %j", (line, parsed) => expect(parse(line)).toEqual(parsed))

  it("takes the years on the gauge", () => {
    for (const band of depthBands()) expect(parse(`year ${yearWord(band)}`)).toEqual({ id: "year", arg: expect.stringMatching(/^\d{4}$/) })
  })

  it.each([
    ["", "env"],
    ["fly", "env"],
    ["s", "sound"],
    ["env mars", "reef"],
    ["__proto__", "env"],
  ])("offers choices for %j", (line, choice) => {
    const got = parse(line)
    expect("suggest" in got && got.suggest).toContain(choice)
  })

  it.each([
    ["", ""],
    ["en", "v"],
    ["env ke", "lp"],
    ["env kelp", ""],
    ["ask hel", ""],
    ["constructor x", ""],
  ])("finishes %j with %j", (line, rest) => expect(complete(line)).toBe(rest))
})
