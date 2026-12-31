import { describe, expect, it } from "vitest"

import { pickLabels, type LabelBox } from "../labelLayout"
import { RENDER_SCALE, createRenderScale, isSoftwareGl, type RenderStep } from "../renderScale"
import { sortCopies } from "../scene/scenery"

describe("pickLabels", () => {
  const box = (x: number, y: number, rank: number): LabelBox => ({ x, y, width: 100, height: 20, rank })
  it.each<[string, LabelBox[], boolean[]]>([
    ["apart: all show", [box(0, 0, 1), box(200, 0, 2)], [true, true]],
    ["overlap: the lower rank keeps the place", [box(0, 0, 2), box(30, 5, 1)], [false, true]],
    ["a hidden tag does not block others", [box(0, 0, 1), box(60, 0, 2), box(130, 0, 3)], [true, false, true]],
    ["equal rank: the first stays", [box(0, 0, 1), box(0, 0, 1)], [true, false]],
    ["none", [], []],
  ])("%s", (_name, boxes, want) => {
    expect(pickLabels(boxes)).toEqual(want)
  })
})

describe("createRenderScale", () => {
  const feed = (seconds: number, frames: number) => {
    const scale = createRenderScale()
    return Array.from({ length: frames }, () => scale.sample(seconds)).filter((s) => s !== null)
  }
  it.each<[string, number, number, readonly RenderStep[]]>([
    ["60 fps keeps full resolution", 1 / 60, 600, []],
    ["20 fps walks down to the floor and stays", 1 / 20, 600, RENDER_SCALE.steps.slice(1)],
    ["1 fps goes straight to the plain picture", 1, 4, RENDER_SCALE.steps.slice(-1)],
  ])("%s", (_name, seconds, frames, want) => {
    expect(feed(seconds, frames)).toEqual(want)
  })
  it.each([
    ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)", true],
    ["llvmpipe (LLVM 15.0.7, 256 bits)", true],
    ["ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)", true],
    ["ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)", false],
    ["Apple GPU", false],
    ["", false],
  ])("knows %s", (name, want) => {
    expect(isSoftwareGl(name)).toBe(want)
  })
  it("starts plain, once, where there is no GPU", () => {
    const scale = createRenderScale(true)
    expect([scale.sample(1 / 60), scale.sample(1)]).toEqual([RENDER_SCALE.steps.at(-1), null])
  })
  it("forgets a stall after reset", () => {
    const scale = createRenderScale()
    for (let i = 0; i < 3; i++) scale.sample(5)
    scale.reset()
    expect(scale.sample(1 / 60)).toBeNull()
  })
})

describe("sortCopies", () => {
  // Three copies of radius 1 along x, seen from the origin.
  const spheres = new Float32Array([2, 0, 0, 1, 12, 0, 0, 1, -5, 0, 0, 1])
  const eye = { x: 0, y: 0, z: 0 }
  const rule = { radii: 6, reach: 24 }
  it.each([
    ["near ones get detail", () => true, rule, [0, 2], [1]],
    ["out of view is skipped", (x: number) => x > 0, rule, [0], [1]],
    ["one level only", () => true, null, [], [0, 1, 2]],
    ["reach caps the detail distance", () => true, { radii: 6, reach: 3 }, [0], [1, 2]],
  ] as const)("%s", (_name, visible, r, near, light) => {
    const out = { near: [99], light: [99] }
    sortCopies(spheres, eye, visible, r, out)
    expect(out).toEqual({ near, light })
  })
})
