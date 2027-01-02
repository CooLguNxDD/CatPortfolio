/** Places props on the seabed and on each other. Pure and seeded: the same reef every visit. */
import { CAT_X, CAT_Z, TANK_HALF_D, TANK_HALF_W } from "@/blocks/fishTankLayout"
import { Rng, TAU, clamp, hashString, hexLinear, normalize, type V3 } from "@/fish/gen/field"
import type { MeshData } from "@/fish/gen/mesh"
import type { ScatterSpec, TankEnvironment } from "./schema"

export interface Placement {
  /** Column-major 4x4 per instance. */
  matrices: Float32Array
  /** RGB multiplier per instance. */
  tints: Float32Array
}

export interface Lamp {
  at: V3
  reach: number
  /** Linear RGB. */
  color: V3
}

export interface PlacedProp {
  prop: string
  variant: number
  far: boolean
  placement: Placement
  /** The copies that light up their surroundings. */
  lamps: Lamp[]
  /** Tints are lamp colours, for the glowing parts only. */
  painted: boolean
}

interface Instance {
  matrix: number[]
  tint: V3
}

/** Turn (0,1,0) toward `up`, spin by `yaw`, scale, move. */
function compose(p: V3, up: V3, yaw: number, s: number): number[] {
  const n = normalize(up)
  const c = Math.cos(yaw)
  const q = Math.sin(yaw)
  const ref: V3 = Math.abs(n[1]) > 0.999 ? [1, 0, 0] : normalize([1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]])
  const bit: V3 = [ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]]
  const x: V3 = [ref[0] * c + bit[0] * q, ref[1] * c + bit[1] * q, ref[2] * c + bit[2] * q]
  const z: V3 = [bit[0] * c - ref[0] * q, bit[1] * c - ref[1] * q, bit[2] * c - ref[2] * q]
  return [x[0] * s, x[1] * s, x[2] * s, 0, n[0] * s, n[1] * s, n[2] * s, 0, z[0] * s, z[1] * s, z[2] * s, 0, p[0], p[1], p[2], 1]
}

function apply(m: readonly number[], x: number, y: number, z: number, w: number): V3 {
  return [0, 1, 2].map((r) => m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]! * w) as V3
}

function heightOf(m: MeshData): number {
  let top = 0
  for (let i = 1; i < m.position.length; i += 3) top = Math.max(top, m.position[i]!)
  return top
}

export interface ScatterInput {
  id: string
  env: TankEnvironment
  tier: 0 | 1
  ground: (x: number, z: number) => number
  /** Meshes of a prop's variants at the detail this placement uses. */
  meshes: (prop: string, far: boolean) => MeshData[]
}

/** Tall things keep clear of the paws and of the space where the big fish turn. */
const CAT_CLEAR = 9

function ringPoint(rng: Rng, s: ScatterSpec): [number, number] {
  const [e0, e1] = s.edge ?? [0, 1]
  const e = rng.range(e0, e1)
  const a = rng.range(0, TAU)
  const c = Math.cos(a)
  const q = Math.sin(a)
  // Walk out along the angle to the box ring at `e`.
  const k = e / Math.max(Math.abs(c), Math.abs(q))
  const back = s.back ?? 0.5
  const z = Math.abs(q * k) * (rng.unit() < back ? -1 : 1)
  return [c * k * TANK_HALF_W, z * TANK_HALF_D]
}

interface Host {
  mesh: MeshData
  matrix: number[]
  /** Height above its foot, in units. */
  top: number
}

/** Yields one entry per prop variant, in file order. */
export function* scatter({ id, env, tier, ground, meshes }: ScatterInput): Generator<PlacedProp> {
  /** Earlier instances, so later rows can grow `on` them. */
  const hosts = new Map<string, Host[]>()
  for (const [row, s] of env.scatter.entries()) {
    const rng = new Rng(hashString(`${id}:${row}`))
    const far = s.far === true
    const shapes = meshes(s.prop, far)
    const tops = shapes.map(heightOf)
    const out: Instance[][] = shapes.map(() => [])
    const lamps: Lamp[][] = shapes.map(() => [])
    let lit = 0
    const base = hosts.get(`${s.on}|${far}`) ?? []
    let clump: [number, number] = [0, 0]
    const total = s.count[tier]
    for (let i = 0; i < total; i++) {
      const v = i % shapes.length
      const scale = rng.range(s.scale[0], s.scale[1])
      const yaw = s.turn === undefined ? rng.range(0, TAU) : rng.range(-s.turn, s.turn)
      let up: V3 = [rng.range(-1, 1) * (s.lean ?? 0.04), 1, rng.range(-1, 1) * (s.lean ?? 0.04)]
      let p: V3
      if (s.on !== undefined) {
        if (!base.length) break
        const host = base[Math.floor(rng.unit() * base.length)]!
        const spot = perch(rng, host)
        if (!spot) continue
        p = spot.p
        up = [up[0] + spot.n[0] * 0.55, 1, up[2] + spot.n[2] * 0.55]
      } else {
        if (!s.clump || i % s.clump === 0) clump = ringPoint(rng, s)
        const r = s.clump ? Math.sqrt(rng.unit()) * 1.1 * Math.sqrt(s.clump) * s.scale[1] * (far ? 1.4 : 1) : 0
        const a = rng.range(0, TAU)
        let x = clump[0] + Math.cos(a) * r
        let z = clump[1] + Math.sin(a) * r
        if (!far) {
          x = clamp(x, -TANK_HALF_W + 1.2, TANK_HALF_W - 1.2)
          z = clamp(z, -TANK_HALF_D + 1.2, TANK_HALF_D - 1.2)
        }
        if (Math.hypot(x - CAT_X, z - CAT_Z) < CAT_CLEAR && tops[v]! * scale > 24) continue
        p = [x, ground(x, z), z]
      }
      p[1] -= s.sink * tops[v]! * scale
      if (s.tilt) up = [Math.sin(yaw * 3) * s.tilt, 1, Math.cos(yaw * 5) * s.tilt]
      const matrix = compose(p, up, yaw, scale)
      const t = s.tint ?? 0.06
      const light = (s.shade ?? 1) * (1 + rng.range(-t, t))
      const color = s.lamp && hexLinear(s.lamp.colors[i % s.lamp.colors.length]!)
      // Spread over the copies, so the light does not pile up on the first clump.
      if (s.lamp && color && lit < s.lamp.count[tier] && i >= Math.floor((lit * total) / s.lamp.count[tier])) {
        lit++
        lamps[v]!.push({ at: apply(matrix, 0, tops[v]! * s.lamp.at, 0, 1), reach: s.lamp.reach, color })
      }
      out[v]!.push({ matrix, tint: s.lamp?.paints && color ? color : [light * (1 + rng.range(-t, t)), light * (1 + rng.range(-t, t) * 0.6), light * (1 + rng.range(-t, t))] })
      const key = `${s.prop}|${far}`
      const list = hosts.get(key) ?? []
      list.push({ mesh: shapes[v]!, matrix, top: tops[v]! * scale })
      hosts.set(key, list)
    }
    for (const [variant, list] of out.entries()) {
      if (!list.length) continue
      yield {
        prop: s.prop,
        variant,
        far,
        lamps: lamps[variant]!,
        painted: s.lamp?.paints === true,
        placement: { matrices: Float32Array.from(list.flatMap((q) => q.matrix)), tints: Float32Array.from(list.flatMap((q) => q.tint)) },
      }
    }
  }
}

/** A random up-facing point on the upper half of an earlier prop. */
function perch(rng: Rng, { mesh, matrix, top }: Host): { p: V3; n: V3 } | null {
  const count = mesh.position.length / 3
  for (let k = 0; k < 32; k++) {
    const i = Math.floor(rng.unit() * count) * 3
    const p = apply(matrix, mesh.position[i]!, mesh.position[i + 1]!, mesh.position[i + 2]!, 1)
    if (p[1] - matrix[13]! < top * 0.45) continue
    const n = normalize(apply(matrix, mesh.normal[i]!, mesh.normal[i + 1]!, mesh.normal[i + 2]!, 0))
    if (n[1] > 0.3) return { p, n }
  }
  return null
}
