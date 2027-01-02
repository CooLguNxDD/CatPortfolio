import { describe, expect, it } from "vitest"

import { liftTag, pickLevels, type Rect, type TagBox, type TagLevel } from "../labelLayout"
import { RENDER_SCALE, createRenderScale, isSoftwareGl, type RenderStep } from "../renderScale"
import { sortCopies } from "../scene/scenery"

describe("pickLevels", () => {
  const view: Rect = { left: 0, top: 0, right: 1000, bottom: 500 }
  const room = { grow: 12, keep: 3 }
  const sizes = [[40, 26], [140, 26], [200, 46]] as const
  const tag = (x: number, rank: number, more: Partial<TagBox> = {}): TagBox => ({ x, tops: [100, 100, 100], sizes, want: 2, held: 0, rank, ...more })
  const panel: Rect = { left: 560, top: 0, right: 1000, bottom: 500 }
  it.each<[string, TagBox[], Rect[], TagLevel[]]>([
    ["apart: every name shows", [tag(200, 1), tag(500, 2)], [], [2, 2]],
    ["no room for a name: the farther one keeps its animal", [tag(200, 2), tag(310, 1)], [], [1, 2]],
    ["no room at all: it gives way", [tag(200, 2), tag(210, 1)], [], [0, 2]],
    ["a hidden tag does not block others", [tag(200, 1), tag(210, 2), tag(400, 3)], [], [2, 0, 2]],
    ["equal rank: the first stays", [tag(200, 1), tag(200, 1)], [], [2, 0]],
    ["pointed at: it says everything", [tag(200, -Infinity, { want: 3 })], [], [3]],
    ["near the edge it shrinks", [tag(50, 1)], [], [1]],
    ["over the edge it goes", [tag(5, 1)], [], [0]],
    ["beside a panel it shrinks, under it it goes", [tag(520, 1), tag(700, 2)], [panel], [1, 0]],
    ["a tag needs room to open", [tag(484, 1)], [panel], [1]],
    ["but keeps what it has", [tag(484, 1, { held: 2 })], [panel], [2]],
    ["a big tag that does not fit falls back to the small one, in its own place", [tag(60, -Infinity, { want: 3, held: 2, tops: [100, 100, 80], sizes: [[40, 26], [100, 26], [200, 46]] })], [], [2]],
    ["none", [], [], []],
  ])("%s", (_name, tags, taken, want) => {
    expect(pickLevels(tags, view, taken, room)).toEqual(want)
  })
})

describe("liftTag", () => {
  const view: Rect = { left: 0, top: 0, right: 1000, bottom: 400 }
  const bar: Rect = { left: 200, top: 340, right: 800, bottom: 390 }
  const at = (x: number, top: number): Rect => ({ left: x - 70, top, right: x + 70, bottom: top + 26 })
  it.each<[string, Rect, number, number]>([
    ["free water: it stays under its fish", at(500, 200), 150, 200],
    ["behind the bar: it sits on top of it", at(500, 330), 250, 301],
    ["below the view, beside the bar: it comes back in", at(60, 420), 300, 361],
    ["the fish itself is behind the bar: it stays put", at(500, 360), 330, 360],
  ])("%s", (_name, box, highest, want) => {
    expect(liftTag(box, highest, view, [bar], 12)).toBe(want)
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
