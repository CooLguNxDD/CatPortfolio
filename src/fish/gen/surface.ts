/**
 * Colour and light for a meshed field: a base colour that shifts toward the
 * tip, tone noise, patches of growth on up-facing faces, spots, glowing tips
 * and occlusion probed from the field itself, so crevices are dark without a
 * texture or a runtime pass.
 */
import { clamp, fbm3, hexLinear, lerp, lerp3, noise3, smoothstep, type V3 } from "./field"
import { MeshBuilder, type MeshData } from "./mesh"
import { surfaceNets, type Field } from "./nets"

export interface Growth {
  color: string
  /** Patch size in units. */
  patch: number
  /** 0..1 share of the up-facing surface that is covered. */
  cover: number
  /** Up-facing threshold (normal y) where it starts. */
  up: number
}

export interface Surface {
  color: string
  tip: string
  /** Brightness noise: size in units, amount 0..1. */
  tone: [number, number]
  growth?: Growth[]
  /** Glow of the top share of the shape, 0..1. */
  glow?: number
  /** Occlusion probe step in units and its strength. */
  occlusion: [number, number]
}

const PROBES = 3

export interface MeshFieldOptions {
  lo: V3
  hi: V3
  cell: number
  seed: number
  surface: Surface
  /** Stands on y = 0: its foot is darkened. Default true. */
  grounded?: boolean
  /** Extra per-vertex colour, given the position and height share. */
  paint?: (p: V3, n: V3, c: V3, height01: number) => V3
}

/** Mesh a field and bake its surface. */
export function meshField(f: Field, o: MeshFieldOptions): MeshData {
  const { position, index } = surfaceNets(f, o.lo, o.hi, o.cell)
  const base = hexLinear(o.surface.color)
  const tip = hexLinear(o.surface.tip)
  const growth = (o.surface.growth ?? []).map((g) => ({ ...g, rgb: hexLinear(g.color) }))
  const [toneSize, toneAmp] = o.surface.tone
  const [step, strength] = o.surface.occlusion
  let top = 1e-6
  for (let i = 1; i < position.length; i += 3) top = Math.max(top, position[i]!)

  const b = new MeshBuilder()
  const e = o.cell * 0.6
  for (let i = 0; i < position.length; i += 3) {
    const x = position[i]!
    const y = position[i + 1]!
    const z = position[i + 2]!
    let nx = f(x + e, y, z) - f(x - e, y, z)
    let ny = f(x, y + e, z) - f(x, y - e, z)
    let nz = f(x, y, z + e) - f(x, y, z - e)
    const l = Math.hypot(nx, ny, nz) || 1
    nx /= l
    ny /= l
    nz /= l
    const h = clamp(y / top, 0, 1)
    let c = lerp3(base, tip, smoothstep(0.05, 1, h))
    const tone = 1 + toneAmp * fbm3(o.seed ^ 0x51, x / toneSize, y / toneSize, z / toneSize, 3)
    c = [c[0] * tone, c[1] * tone, c[2] * tone]
    let short = 0
    for (let k = 1; k <= PROBES; k++) {
      const d = step * k
      short += Math.max(0, d - f(x + nx * d, y + ny * d, z + nz * d)) / (d * (k + 1))
    }
    growth.forEach((g, gi) => {
      const up = smoothstep(g.up, Math.min(1, g.up + 0.45), ny)
      const n = 0.5 + 0.5 * noise3(o.seed ^ (0x2055 + gi * 977), x / g.patch, y / g.patch, z / g.patch)
      c = lerp3(c, g.rgb, up * smoothstep(1 - g.cover, 1 - g.cover * 0.55, n) * 0.92)
    })
    if (o.paint) c = o.paint([x, y, z], [nx, ny, nz], c, h)
    const ground = o.grounded === false ? 1 : lerp(0.45, 1, smoothstep(0, top * 0.18, y))
    b.vertex({
      p: [x, y, z],
      n: [nx, ny, nz],
      c: [Math.max(0, c[0]), Math.max(0, c[1]), Math.max(0, c[2])],
      ao: clamp((1 - strength * short) * ground, 0.08, 1),
      glow: (o.surface.glow ?? 0) * smoothstep(0.55, 1, h),
    })
  }
  for (const i of index) b.idx.push(i)
  return b.build()
}
