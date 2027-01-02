import { describe, expect, it } from "vitest"

import { TANK_ENVIRONMENTS, TANK_ENVIRONMENT_OPTIONS, resolveTankEnvironment } from "../env/environments"
import { scatter } from "../env/scatter"
import { EnvironmentsSchema } from "../env/schema"
import { buildTerrain, heightField } from "../env/terrain"
import { buildCat } from "../gen/cat/build"
import { createAssetFactory } from "../gen/client"
import { PROP_SPECS, SPECIES_SPECS, runJob } from "../gen/jobs"
import { facet } from "../gen/facet"
import { triangleCount, type MeshData } from "../gen/mesh"
import { meshField } from "../gen/surface"
import { CreatureSpecSchema, PropSpecSchema } from "../gen/schemas"
import { HERO_SPECIES } from "../heroSpecies"
import { getModelInfo } from "../modelInfo"
import { createSchool, fishAt } from "../scene/schoolMotion"
import { MAX_LAMPS } from "../scene/water"
import { TANK_HALF_D, TANK_HALF_W, WATER_Y } from "@/blocks/fishTankLayout"
import { sceneFromLayout } from "../sceneFromLayout"
import { loadBaked } from "@/content/loadLayout"

/** Detail level 0 is the light mesh, drawn by the hundred; 1 is for copies close to the camera. */
const LIGHT = 0
const DETAILED = 1
const TRIANGLE_BUDGET = { [LIGHT]: 13_000, [DETAILED]: 60_000 }
const CAT_FACETS = 1_000
/** A small box-like stand-in: planting rules only need something with a top and sides. */
const STAND_IN = runJob("prop", { id: "pebble", tier: LIGHT }).result

/** Finite, in-range, lit: what a mesh needs before it may reach the GPU. */
function meshFaults(...parts: MeshData[]): string[] {
  const faults = new Set<string>()
  const flag = (bad: boolean, name: string) => void (bad && faults.add(name))
  flag(parts.every((m) => m.index.length < 3), "empty")
  for (const m of parts) {
    const n = m.position.length / 3
    flag(m.normal.length !== n * 3 || m.color.length !== n * 3 || m.fx.length !== n * 4, "attribute length")
    for (const i of m.index) flag(i >= n, "index out of range")
    for (const a of [m.position, m.normal, m.color, m.fx]) for (const v of a) flag(!Number.isFinite(v), "not finite")
    for (const c of m.color) flag(c < 0, "negative colour")
    for (let i = 0; i < n * 3; i += 3) flag(Math.abs(Math.hypot(m.normal[i]!, m.normal[i + 1]!, m.normal[i + 2]!) - 1) > 0.02, "normal not unit length")
  }
  return [...faults]
}

describe("asset data", () => {
  it.each(Object.entries(PROP_SPECS))("prop %s matches its schema", (_id, spec) => {
    expect(PropSpecSchema.safeParse(spec).error?.issues ?? []).toEqual([])
  })
  it.each(Object.entries(SPECIES_SPECS))("species %s matches its schema", (_id, spec) => {
    expect(CreatureSpecSchema.safeParse(spec).error?.issues ?? []).toEqual([])
  })
  it("every project track has an animal with a name", () => {
    for (const [domain, id] of Object.entries(HERO_SPECIES)) {
      expect(SPECIES_SPECS, domain).toHaveProperty(id)
      expect(getModelInfo(domain).displayName).not.toBe("")
    }
  })
})

describe("generated meshes", () => {
  it.each(Object.keys(PROP_SPECS).flatMap((id) => [[id, LIGHT], [id, DETAILED]] as const))("prop %s at detail %i builds clean and in budget", (id, tier) => {
    const { result } = runJob("prop", { id, tier })
    expect(result).toHaveLength(PROP_SPECS[id]!.variants)
    expect(meshFaults(...result)).toEqual([])
    expect(Math.max(...result.map((m) => m.index.length / 3))).toBeLessThan(TRIANGLE_BUDGET[tier])
  })

  it.each(["reef_rock", "staghorn", "giant_kelp"])("%s comes out the same every time", (id) => {
    const [a, b] = [0, 1].map(() => runJob("prop", { id, tier: LIGHT }).result[0]!)
    expect(b).toEqual(a)
  })

  it.each(Object.keys(SPECIES_SPECS))("species %s builds clean, with a painted skin", (id) => {
    const { mesh, skin } = runJob("creature", { id, tier: LIGHT, skin: [64, 32] }).result
    expect(meshFaults(mesh.body, mesh.fins)).toEqual([])
    for (const m of [mesh.body, mesh.fins]) expect(m.move.length).toBe((m.position.length / 3) * 4)
    expect(new Set(skin.rgba).size).toBeGreaterThan(8)
  })

  it("the cat builds every part clean, in few flat facets", () => {
    const parts = Object.entries(buildCat())
    for (const [part, m] of parts) expect(meshFaults(m), part).toEqual([])
    expect(parts.reduce((n, [, m]) => n + triangleCount(m), 0)).toBeLessThan(CAT_FACETS)
  })
})

describe("facet", () => {
  const R = 2
  const at = (m: MeshData, i: number) => [m.position[i * 3]!, m.position[i * 3 + 1]!, m.position[i * 3 + 2]!] as const
  const ball = meshField((x, y, z) => Math.hypot(x, y, z) - R, {
    lo: [-2.6, -2.6, -2.6], hi: [2.6, 2.6, 2.6], cell: 0.2, seed: 1, grounded: false,
    surface: { color: "#808080", tip: "#808080", tone: [1, 0], occlusion: [0.5, 0] },
  })

  it.each([60, 160])("folds a ball into %i flat facets that still close and keep its size", (target) => {
    const m = facet(ball, target)
    expect(meshFaults(m)).toEqual([])
    expect(triangleCount(m)).toBeLessThanOrEqual(target)
    const open = new Map<string, number>()
    let volume = 0
    for (let i = 0; i < m.position.length / 3; i += 3) {
      const [a, b, c] = [at(m, i), at(m, i + 1), at(m, i + 2)]
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        const key = [p!.join(), q!.join()].sort().join("|")
        open.set(key, (open.get(key) ?? 0) + 1)
      }
    }
    expect([...open.values()].filter((n) => n !== 2)).toEqual([])
    // Outward facing (positive) and not shrunk away.
    expect(volume / ((4 / 3) * Math.PI * R ** 3)).toBeGreaterThan(0.75)
  })
})

describe("environments", () => {
  const ids = Object.keys(TANK_ENVIRONMENTS)

  it("match the schema and only name props and species that exist", () => {
    expect(EnvironmentsSchema.safeParse(TANK_ENVIRONMENTS).error?.issues ?? []).toEqual([])
    const missing = Object.entries(TANK_ENVIRONMENTS).flatMap(([id, e]) => [
      ...e.scatter.filter((s) => !(s.prop in PROP_SPECS)).map((s) => `${id}: prop ${s.prop}`),
      ...e.schools.filter((s) => !(s.species in SPECIES_SPECS)).map((s) => `${id}: species ${s.species}`),
      // A row can only grow on a prop placed before it.
      ...e.scatter.filter((s, i) => s.on && !e.scatter.slice(0, i).some((h) => h.prop === s.on)).map((s) => `${id}: ${s.prop} on ${s.on}`),
    ])
    expect(missing).toEqual([])
    expect(TANK_ENVIRONMENT_OPTIONS.map((o) => o.id)).toEqual(ids)
  })

  it.each(ids)("%s grows a finite seabed with everything planted, twice the same", (id) => {
    const env = TANK_ENVIRONMENTS[id]!
    const ground = heightField(id, env.ground)
    const terrain = buildTerrain(id, env.ground, LIGHT)
    expect([meshFaults(terrain.near), meshFaults(terrain.far)]).toEqual([[], []])

    const plant = () => [...scatter({ id, env, tier: LIGHT, ground, meshes: () => STAND_IN })]
    const first = plant()
    expect(new Set(first.map((p) => p.prop))).toEqual(new Set(env.scatter.filter((s) => s.count[LIGHT] > 0).map((s) => s.prop)))
    for (const p of first) {
      expect(p.placement.matrices.every(Number.isFinite), p.prop).toBe(true)
      expect(p.placement.tints.length / 3).toBe(p.placement.matrices.length / 16)
    }
    expect(plant().map((p) => p.placement.matrices)).toEqual(first.map((p) => p.placement.matrices))
  })

  it.each(ids.flatMap((id) => ([LIGHT, DETAILED] as const).map((tier) => [id, tier] as const)))("%s at detail %i lights its lamps, no more than the shaders read", (id, tier) => {
    const env = TANK_ENVIRONMENTS[id]!
    const wanted = env.scatter.reduce((n, s) => n + (s.lamp?.count[tier] ?? 0), 0)
    const placed = [...scatter({ id, env, tier, ground: heightField(id, env.ground), meshes: () => STAND_IN })]
    const lamps = placed.flatMap((p) => p.lamps)
    expect(lamps).toHaveLength(wanted)
    expect(wanted).toBeGreaterThan(0)
    expect(wanted).toBeLessThanOrEqual(MAX_LAMPS)
    for (const l of lamps) {
      expect([...l.at, ...l.color, l.reach].every(Number.isFinite)).toBe(true)
      expect(Math.max(Math.abs(l.at[0]) / TANK_HALF_W, Math.abs(l.at[2]) / TANK_HALF_D)).toBeLessThan(1.1)
    }
    // At night everything glows.
    expect([env.night.lamps, env.night.motes, env.motes.count[tier]].every((v) => v > 0)).toBe(true)
  })

  it.each(ids)("%s keeps its schools under the surface", (id) => {
    for (const spec of TANK_ENVIRONMENTS[id]!.schools) {
      const school = createSchool(spec, 24, 5)
      const at = { x: 0, y: 0, z: 0 }
      for (let t = 0; t < 120; t += 7) {
        for (const f of school.fish) expect(fishAt(school, f, t, at).y).toBeLessThan(WATER_Y)
      }
    }
  })

  it.each([
    ["the visitor's pick wins", "kelp", "abyss", "kelp"],
    ["then the layout's", null, "abyss", "abyss"],
    ["an unknown pick falls through", "gone", "river", "river"],
    ["prototype names are not environments", "toString", undefined, "reef"],
    ["nothing set is the reef", undefined, null, "reef"],
  ])("%s", (_name, pick, authored, want) => {
    expect(resolveTankEnvironment(pick, authored)).toBe(want)
  })

  it("the baked layout opens a known environment", () => {
    const theme = sceneFromLayout(loadBaked()).tankTheme
    expect(resolveTankEnvironment(null, theme)).toBeTruthy()
  })
})

describe("asset factory", () => {
  /** Stand-in worker: answers with the real job, or fails to start. */
  class FakeWorker {
    onmessage: ((e: MessageEvent) => void) | null = null
    onerror: ((e: ErrorEvent) => void) | null = null
    readonly broken: boolean
    constructor(broken: boolean) {
      this.broken = broken
    }
    postMessage({ key, kind, args }: { key: number; kind: "prop"; args: { id: string; tier: 0 | 1 } }) {
      queueMicrotask(() => {
        if (this.broken) this.onerror?.({ preventDefault() {} } as ErrorEvent)
        else this.onmessage?.({ data: { key, result: runJob(kind, args).result } } as MessageEvent)
      })
    }
    terminate() {}
  }

  it.each([
    ["no worker support", () => null],
    ["a working worker", () => new FakeWorker(false)],
    ["a worker that cannot start", () => new FakeWorker(true)],
  ])("builds with %s, and only once per asset", async (_name, make) => {
    const factory = createAssetFactory(make as unknown as () => Worker | null)
    const ids = ["pebble", "shell", "seagrass"]
    const built = await Promise.all(ids.map((id) => factory.get("prop", { id, tier: LIGHT })))
    expect(built.map((b) => b.length)).toEqual(ids.map((id) => PROP_SPECS[id]!.variants))
    const [a, b] = [0, 1].map(() => factory.get("prop", { id: ids[0]!, tier: LIGHT }))
    expect(a).toBe(b)
  })

  it("builds an animal before the props that were already waiting", async () => {
    const factory = createAssetFactory((() => new FakeWorker(false)) as unknown as () => Worker | null)
    const done: string[] = []
    const prop = (id: string) => factory.get("prop", { id, tier: LIGHT }).then(() => done.push(id))
    // More props than workers, so some have to wait.
    const props = ["pebble", "shell", "seagrass", "reef_rock", "staghorn", "giant_kelp"].map(prop)
    const fish = factory.get("creature", { id: "clownfish", tier: LIGHT, skin: [64, 32] }).then(() => done.push("clownfish"))
    await Promise.all([...props, fish])
    expect(done.indexOf("clownfish")).toBeLessThan(done.indexOf("giant_kelp"))
  })

  it("reports a failed build and lets it be asked for again", async () => {
    const factory = createAssetFactory(() => null)
    const first = factory.get("prop", { id: "no-such-prop", tier: LIGHT })
    await expect(first).rejects.toThrow()
    const again = factory.get("prop", { id: "no-such-prop", tier: LIGHT })
    expect(again).not.toBe(first)
    await expect(again).rejects.toThrow()
  })
})
