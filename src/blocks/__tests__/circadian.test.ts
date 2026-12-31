import { afterEach, describe, expect, it, vi } from "vitest"

import { resolveCircadianPhase, resolveTankThemePalette, type CircadianMode, type CircadianPhase } from "../fishTankTokens"

/** Tests run without a DOM: stub just enough for a real `--bg` read. */
function stubSurface(bgOklch: string) {
  vi.stubGlobal("document", { documentElement: {} })
  vi.stubGlobal(
    "getComputedStyle",
    () => ({ getPropertyValue: (name: string) => (name === "--bg" ? bgOklch : "") }) as CSSStyleDeclaration,
  )
}
const LIGHT_BG = "oklch(0.958 0.006 265)"
const DARK_BG = "oklch(0.243 0.030 284)"

describe("resolveCircadianPhase", () => {
  it.each<[number, CircadianMode | undefined, CircadianPhase]>([
    [13, "auto", "day"],
    [23, "auto", "night"],
    [4, "auto", "night"],
    [13, "night", "night"],
    [2, "day", "day"],
    [12, undefined, "day"],
  ])("hour %i with mode %s is %s", (hour, mode, phase) => {
    expect(resolveCircadianPhase(new Date(2026, 7, 10, hour, 0), mode)).toBe(phase)
  })
})

describe("resolveTankThemePalette", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    ["dark by day", DARK_BG, "day", { light: false, phase: "day", drift: false }],
    ["dark by night", DARK_BG, "night", { light: false, phase: "night", drift: true }],
    ["light by day", LIGHT_BG, "day", { light: true, phase: "day", drift: false }],
    ["light by night keeps daylight", LIGHT_BG, "night", { light: true, phase: "day", drift: false }],
  ] as const)("%s", (_name, bg, phase, want) => {
    stubSurface(bg)
    const p = resolveTankThemePalette(phase)
    expect({ light: p.light, phase: p.phase, drift: p.faunaTimeScale < 1 }).toEqual(want)
  })
})
