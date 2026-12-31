/**
 * The cat on the rim, built from `cat.json`: smooth blobs per moving part,
 * meshed, folded into flat facets and joined by a few hand-placed ones (ears,
 * nose). Pure; runs in the asset worker. The rig that moves the parts is `object3D/Cat/mesh/catGiantMesh.ts`.
 */
import { facet } from "../facet"
import { cross, hexLinear, lerp3, normalize, sdCapsule, sdEllipsoid, smax, smin, smoothstep, type V3 } from "../field"
import { MeshBuilder, type MeshData } from "../mesh"
import type { Field } from "../nets"
import { meshField } from "../surface"
import CAT from "./cat.json"

interface Blob {
  ball?: V3
  tube?: [V3, V3]
  r: number[]
  /** Blend radius with what came before. */
  k: number
  mirror?: boolean
  cut?: boolean
}
interface Paint {
  at: V3
  r: V3
  color: string
  mirror?: boolean
}
interface Poly {
  color: string
  points: V3[]
  faces: [number, number, number][]
}
interface PartSpec {
  /** Fineness of the shape before folding, in units. */
  cell: number
  /** Flat facets it is folded into. */
  facets: number
  blobs: Blob[]
  /** Hand-placed facets: ears, nose. */
  polys?: Poly[]
  paint: Paint[]
}
interface CatSpec {
  /** Size of the whole cat, and of its head on top of that. */
  scale: { body: number; head: number }
  coat: string
  pivots: Record<"head" | "earL" | "earR" | "eyeL" | "eyeR" | "shoulder" | "elbow" | "wrist" | "tail", V3>
  /** Radius, depth as a share of it, how far the eyeball leans back, and how high the pupil rests. */
  eye: { radius: number; flat: number; tilt: number; lift: number }
  /** The perch: its top, radii, thickness and place; `turns` of rope reach the floor. */
  tower: { top: number; radius: [number, number]; thick: number; z: number; turns: number }
  tail: { bones: number; length: number; radius: [number, number] }
  parts: Record<string, PartSpec | { mirrorOf: string }>
}

export const CAT_SPEC = CAT as unknown as CatSpec

/** Low poly parts by id. */
export type CatMeshes = Record<string, MeshData>

const flip = (p: V3): V3 => [-p[0], p[1], p[2]]

/** Both sides of a mirrored entry. */
function sides<T extends { mirror?: boolean }>(list: readonly T[], other: (t: T) => T): T[] {
  return list.flatMap((t) => (t.mirror ? [t, other(t)] : [t]))
}

const mirrorBlob = (b: Blob): Blob => ({ ...b, ball: b.ball && flip(b.ball), tube: b.tube && [flip(b.tube[0]), flip(b.tube[1])] })
const mirrorPaint = (p: Paint): Paint => ({ ...p, at: flip(p.at) })

function blobDistance(b: Blob, x: number, y: number, z: number): number {
  if (b.tube) return sdCapsule(x, y, z, b.tube[0], b.tube[1], b.r[0]!, b.r[1]!)
  const c = b.ball!
  return sdEllipsoid(x - c[0], y - c[1], z - c[2], b.r[0]!, b.r[1]!, b.r[2]!)
}

function bounds(blobs: readonly Blob[], pad: number): [V3, V3] {
  const lo: V3 = [1e9, 1e9, 1e9]
  const hi: V3 = [-1e9, -1e9, -1e9]
  for (const b of blobs) {
    if (b.cut) continue
    for (const [i, c] of (b.tube ?? [b.ball!]).entries()) {
      for (const a of [0, 1, 2] as const) {
        const r = b.tube ? b.r[i]! : b.r[a]!
        lo[a] = Math.min(lo[a], c[a] - r - pad)
        hi[a] = Math.max(hi[a], c[a] + r + pad)
      }
    }
  }
  return [lo, hi]
}

function buildPart(spec: PartSpec, seed: number): MeshData {
  const blobs = sides(spec.blobs, mirrorBlob)
  const paint = sides(spec.paint, mirrorPaint).map((p) => ({ ...p, rgb: hexLinear(p.color) }))
  const field: Field = (x, y, z) => {
    let d = 1e9
    for (const b of blobs) {
      const v = blobDistance(b, x, y, z)
      d = b.cut ? smax(d, -v, b.k) : smin(d, v, b.k)
    }
    return d
  }
  const { cell } = spec
  const [lo, hi] = bounds(blobs, cell * 2 + 0.6)
  const smooth = meshField(field, {
    lo,
    hi,
    cell,
    seed,
    grounded: false,
    surface: { color: CAT_SPEC.coat, tip: CAT_SPEC.coat, tone: [1, 0], occlusion: [0.7, 0.8] },
    paint: (p, _n, c) => {
      for (const q of paint) c = lerp3(c, q.rgb, spot(q, p))
      return c
    },
  })
  const b = new MeshBuilder()
  b.append(facet(smooth, spec.facets))
  for (const poly of spec.polys ?? []) {
    const c = hexLinear(poly.color)
    for (const f of poly.faces) {
      const [p, q, r] = f.map((i) => poly.points[i]!) as [V3, V3, V3]
      const n = normalize(cross([q[0] - p[0], q[1] - p[1], q[2] - p[2]], [r[0] - p[0], r[1] - p[1], r[2] - p[2]]))
      const s = b.count
      for (const v of [p, q, r]) b.vertex({ p: v, n, c })
      b.tri(s, s + 1, s + 2)
    }
  }
  return b.build()
}

function spot(q: Paint, p: V3): number {
  return smoothstep(1.25, 0.75, Math.hypot((p[0] - q.at[0]) / q.r[0], (p[1] - q.at[1]) / q.r[1], (p[2] - q.at[2]) / q.r[2]))
}

/** Same part seen in a mirror: flip x, and the winding with it. */
function mirrored(m: MeshData): MeshData {
  const position = m.position.slice()
  const normal = m.normal.slice()
  for (let i = 0; i < position.length; i += 3) {
    position[i] = -position[i]!
    normal[i] = -normal[i]!
  }
  const index = m.index.slice()
  for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!]
  return { position, normal, index, color: m.color.slice(), fx: m.fx.slice(), uv: m.uv.slice(), move: m.move.slice() }
}

export function buildCat(): CatMeshes {
  const out: CatMeshes = {}
  for (const [i, [id, spec]] of Object.entries(CAT_SPEC.parts).entries()) {
    out[id] = "mirrorOf" in spec ? mirrored(out[spec.mirrorOf]!) : buildPart(spec, 700 + i)
  }
  return out
}
