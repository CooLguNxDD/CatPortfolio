import { describe, expect, it } from "vitest"
import type { FishSpecimenInput } from "@/blocks/fishTankLayout"
import { costAfter, COST_START } from "@/blocks/costModel"
import { FLOW_BOX, flowPills, wrapOnce } from "@/blocks/flowLayout"
import { schoolSpots } from "@/components/story/school"
import layout from "@/content/layout.json"
import { ProfilePieceSchema } from "@/content/profilePieces"
import { SCENES } from "@/visuals/registry"
import { fan } from "@/visuals/geometry"
import { metricAt, parseMetric } from "@/visuals/metric"
import { resolveScene, VISUALS } from "@/visuals/resolve"

const pieces = Object.entries(import.meta.glob("../../../public/profile-pieces/*.json", { eager: true, import: "default" }))
  .filter(([file]) => !file.endsWith("index.json"))
  .map(([, piece]) => ProfilePieceSchema.parse(piece))
const tank = layout.blocks.find((b) => b.type === "fishTank") as unknown as { props: { fish: FishSpecimenInput[] } }
const fish: FishSpecimenInput[] = [...tank.props.fish, ...pieces.flatMap((p) => p.fish)]

describe("scenes against the real projects", () => {
  it.each(fish.map((f) => [f.slug, f] as const))("%s has its own scene with every number it names", (slug, f) => {
    const scene = resolveScene(f)
    expect(VISUALS.scenes).toHaveProperty(slug)
    expect(scene.spec, "a counted metric is missing from the fish").not.toBeNull()
    expect(Object.keys(SCENES)).toContain(scene.spec?.kind)
    expect(scene.headline?.label.toLowerCase()).toBe(VISUALS.scenes[slug].headline.toLowerCase())
  })

  it("has no scene without a project", () => {
    expect(Object.keys(VISUALS.scenes).sort()).toEqual(fish.map((f) => f.slug).sort())
  })

  it("draws the plain fish when a tailored layout drops the counted metric or adds a project", () => {
    const counted = fish.find((f) => "count" in VISUALS.scenes[f.slug])!
    expect(resolveScene({ ...counted, metrics: [] })).toMatchObject({ spec: null, count: 0, headline: null })
    expect(resolveScene({ ...counted, slug: "constructor" }).spec).toBeNull()
  })
})

describe("metric text", () => {
  it.each([
    ["−30%", 0.5, "−15%"],
    ["~46", 0, "~0"],
    ["1,200 ms", 1, "1,200 ms"],
    ["99.2%", 0.5, "49.6%"],
    ["3", 0.5, "3"], // too small to count up
    ["24/7", 0.5, "24/7"], // two numbers are not a quantity
  ])("%s at %s reads %s", (raw, progress, text) => {
    expect(metricAt(raw, progress)).toBe(text)
  })
  it("reads thousands", () => expect(parseMetric("$10,000")).toMatchObject({ prefix: "$", value: 10000 }))
})

describe("placement", () => {
  it.each([1, 7, 34, 60])("a fan of %i stays within reach of its hub, no two dots on top of each other", (n) => {
    const dots = fan(n, { x: 0, y: 0 })
    expect(dots).toHaveLength(n)
    for (const d of dots) expect(Math.abs(d.y)).toBeLessThanOrEqual(132.001)
    for (const [i, a] of dots.entries())
      for (const b of dots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(10)
  })

  it.each([1, 2, 5, 8, 12])("a school of %i gives every fish its own column", (n) => {
    const spots = schoolSpots(Array.from({ length: n }, (_, i) => ({ ...fish[0], slug: `f${i}`, depth: i / n })))
    expect(new Set(spots.map((s) => s.x.toFixed(3))).size).toBe(n)
    for (const s of spots) expect(s.x > 0 && s.x < 100 && s.y > 0 && s.y < 100).toBe(true)
  })

  it.each([
    ["Browser", ["Browser"]],
    ["Whiskers Agent server", ["Whiskers", "Agent server"]],
    ["Unbreakableverylongword", ["Unbreakableverylongword"]],
  ])("wraps %s once", (label, lines) => expect(wrapOnce(label)).toEqual(lines))

  it.each([3, 6, 9])("%i flow pills stay inside the drawing", (n) => {
    const labels = ["Browser", "Whiskers Agent server", "A label far longer than any pill could sensibly carry"]
    for (const p of flowPills(Array.from({ length: n }, (_, i) => ({ id: `${i}`, label: labels[i % 3] })))) {
      expect(p.x - p.w / 2).toBeGreaterThanOrEqual(0)
      expect(p.x + p.w / 2).toBeLessThanOrEqual(FLOW_BOX.w)
      expect(p.y - p.h / 2).toBeGreaterThanOrEqual(0)
      expect(p.y + p.h / 2).toBeLessThanOrEqual(FLOW_BOX.h)
    }
  })
})

describe("cost model", () => {
  it.each([
    [COST_START, 6999, 30],
    [{}, 10000, 0],
    [{ runners: 1000, nat: 1000, spot: 1000 }, 5000, 50], // never below the floor
  ])("%j", (levers, after, pct) => expect(costAfter(levers)).toEqual({ after, pct }))
})
