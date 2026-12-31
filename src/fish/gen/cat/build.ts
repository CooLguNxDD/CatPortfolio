/**
 * The cat on the rim, built from `cat.json`: smooth blobs per moving part,
 * meshed, coloured and given a fur length per vertex. Pure; runs in the
 * asset worker. The rig that moves the parts is `object3D/Cat/mesh/catGiantMesh.ts`.
 */
import { hexLinear, lerp3, sdCapsule, sdEllipsoid, smax, smin, smoothstep, type V3 } from "../field"
import type { MeshData } from "../mesh"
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
  /** 1 = no fur here. */
  bare: number
  mirror?: boolean
}
interface PartSpec {
  cell: [number, number]
  fur: number
  blobs: Blob[]
  paint: Paint[]
}
interface CatSpec {
  /** Size of the whole cat, and of its head on top of that. */
  scale: { body: number; head: number }
  coat: { root: string; tip: string; tone: [number, number] }
  pivots: Record<"head" | "earL" | "earR" | "eyeL" | "eyeR" | "shoulder" | "elbow" | "wrist" | "tail", V3>
  eye: { radius: number }
  tail: { bones: number; length: number; radius: [number, number] }
  parts: Record<string, PartSpec | { mirrorOf: string }>
}

export const CAT_SPEC = CAT as unknown as CatSpec

/** Parts whose fur is worn, by id; fx.y of their vertices is the fur length in units. */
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

function buildPart(spec: PartSpec, tier: 0 | 1, seed: number): MeshData {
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
  const cell = spec.cell[tier]
  const [lo, hi] = bounds(blobs, cell * 2 + 0.6)
  const mesh = meshField(field, {
    lo,
    hi,
    cell,
    seed,
    grounded: false,
    surface: { color: CAT_SPEC.coat.tip, tip: CAT_SPEC.coat.tip, tone: CAT_SPEC.coat.tone, occlusion: [0.7, 0.8] },
    paint: (p, _n, c) => {
      for (const q of paint) c = lerp3(c, q.rgb, spot(q, p))
      return c
    },
  })
  for (let i = 0; i < mesh.position.length / 3; i++) {
    const p: V3 = [mesh.position[i * 3]!, mesh.position[i * 3 + 1]!, mesh.position[i * 3 + 2]!]
    let length = spec.fur
    for (const q of paint) length *= 1 - q.bare * spot(q, p)
    mesh.fx[i * 4 + 1] = length
  }
  return mesh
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

export function buildCat(tier: 0 | 1): CatMeshes {
  const out: CatMeshes = {}
  for (const [i, [id, spec]] of Object.entries(CAT_SPEC.parts).entries()) {
    out[id] = "mirrorOf" in spec ? mirrored(out[spec.mirrorOf]!) : buildPart(spec, tier, 700 + i)
  }
  return out
}
