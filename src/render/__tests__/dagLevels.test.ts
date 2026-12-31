import { describe, expect, it } from "vitest"
import type { Layout } from "@/content/schema"
import { splitFolded, visibleBlocks } from "@/render/dagLevels"

const page = (patched: string[] = []) => ({
  meta: { patchedBlockIds: patched },
  blocks: [{ id: "h", type: "hero" }, { id: "p", type: "prose" }, { id: "t", type: "timeline" }],
}) as unknown as Layout
const how = { hide: ["hero"], fold: ["prose"] }
const ids = (blocks: { id: string }[]) => blocks.map((b) => b.id).join("")

describe("what a page hides and folds", () => {
  it.each([
    ["nothing asked", [], {}, "hpt", ""],
    ["hide and fold", [], how, "t", "p"],
    ["chat patched the folded block", ["p"], how, "pt", ""],
    ["chat patched the hidden block", ["h"], how, "ht", "p"],
    ["an earlier answer stays after a later one", ["t"], { ...how, keep: ["p", "h"] }, "hpt", ""],
    ["the page tells it itself, patched or not", ["h"], { ...how, told: ["hero"] }, "t", "p"],
  ])("%s", (_, patched, presentation, open, folded) => {
    const split = splitFolded(page(patched), presentation)
    expect([ids(split.open), ids(split.folded)]).toEqual([open, folded])
    expect(split.open.length + split.folded.length).toBe(visibleBlocks(page(patched), presentation).length)
  })
})
