/** Leaves, stalks, tentacles and shells: built triangle by triangle. */
import { GOLDEN_ANGLE, Rng, TAU, clamp, cross, hexLinear, lerp, lerp3, noise3, normalize, smoothstep, type V3 } from "../field"
import { MeshBuilder, type MeshData } from "../mesh"
import type { Params } from "../schemas"
import type { Tier } from "./solids"

interface RibbonPoint {
  p: V3
  /** Half-width vector. */
  side: V3
  c: V3
  sway: number
  ao: number
}

/** A leaf: a strip of quads with a slight fold along its middle. */
function ribbon(b: MeshBuilder, pts: RibbonPoint[], fold: number, thin: number, vein?: V3): void {
  const start = b.count
  const last = pts.length - 1
  pts.forEach((q, i) => {
    const prev = pts[Math.max(0, i - 1)]!.p
    const next = pts[Math.min(last, i + 1)]!.p
    const along = normalize([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]])
    const n = normalize(cross(q.side, along))
    for (const s of [-1, 0, 1]) {
      const up = s === 0 ? -fold : 0
      const w = Math.hypot(...q.side)
      b.vertex({
        p: [q.p[0] + q.side[0] * s + n[0] * up * w, q.p[1] + q.side[1] * s + n[1] * up * w, q.p[2] + q.side[2] * s + n[2] * up * w],
        // Tilt the halves apart so a flat leaf still catches light as a volume,
        // and lean everything upward: thin leaves glow from the surface light.
        n: normalize([n[0] + q.side[0] * s * 0.5, n[1] + 0.55, n[2] + q.side[2] * s * 0.5]),
        c: s === 0 && vein ? lerp3(q.c, vein, 0.7) : q.c,
        ao: q.ao,
        sway: q.sway,
        thin,
        uv: [(s + 1) / 2, i / last],
      })
    }
  })
  b.grid(start, pts.length, 3)
}

/** A round stalk through points. */
function stalk(b: MeshBuilder, pts: { p: V3; r: number; c: V3; sway: number; glow?: number; ao?: number }[], sides: number): void {
  const start = b.count
  const last = pts.length - 1
  pts.forEach((q, i) => {
    const prev = pts[Math.max(0, i - 1)]!.p
    const next = pts[Math.min(last, i + 1)]!.p
    const t = normalize([next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]])
    const u = normalize(cross(Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], t))
    const v = cross(t, u)
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * TAU
      const n: V3 = [u[0] * Math.cos(a) + v[0] * Math.sin(a), u[1] * Math.cos(a) + v[1] * Math.sin(a), u[2] * Math.cos(a) + v[2] * Math.sin(a)]
      b.vertex({ p: [q.p[0] + n[0] * q.r, q.p[1] + n[1] * q.r, q.p[2] + n[2] * q.r], n, c: q.c, sway: q.sway, glow: q.glow ?? 0, ao: q.ao ?? 1, thin: 0.35 })
    }
  })
  b.grid(start, pts.length, sides + 1)
}

/** Seagrass, vallisneria, carpet grass. */
export function blades(p: Params<"blades">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const b = new MeshBuilder()
  const c0 = hexLinear(p.color)
  const c1 = hexLinear(p.tip)
  const seg = p.segments[tier]
  for (let i = 0; i < p.count[tier]; i++) {
    const a = i * GOLDEN_ANGLE
    const r = p.root * Math.sqrt((i + 0.5) / p.count[tier])
    const h = rng.pick(p.height) * (1 - 0.25 * (r / (p.root || 1)))
    const w = rng.pick(p.width) / 2
    const face = rng.range(0, TAU)
    const lean = a + rng.range(-0.7, 0.7)
    const curl = p.curl * rng.range(0.5, 1.3)
    const hue = rng.range(-0.25, 0.25)
    const pts: RibbonPoint[] = []
    for (let s = 0; s <= seg; s++) {
      const t = s / seg
      const out = curl * t * t * h * 0.5 + r
      const wob = Math.sin(t * 5 + i) * p.wave
      const half = w * (t < 0.08 ? 0.6 + t * 5 : Math.sqrt(Math.max(0, 1 - ((t - 0.08) / 0.92) ** 3)))
      const tw = face + t * 0.9
      pts.push({
        p: [Math.cos(lean) * out + Math.sin(lean) * wob, h * (t - curl * 0.18 * t * t), Math.sin(lean) * out - Math.cos(lean) * wob],
        side: [Math.cos(tw) * Math.max(half, 0.004), 0, Math.sin(tw) * Math.max(half, 0.004)],
        c: lerp3(c0, c1, clamp(t + hue, 0, 1)),
        sway: p.sway * t * t * h,
        ao: lerp(0.35, 1, smoothstep(0, 0.5, t)),
      })
    }
    ribbon(b, pts, 0.18, 0.8)
  }
  return b.build()
}

/** Giant kelp: stipes to the surface with bulbs and long blades. */
export function kelp(p: Params<"kelp">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const b = new MeshBuilder()
  const c0 = hexLinear(p.color)
  const c1 = hexLinear(p.tip)
  for (let k = 0; k < p.stipes; k++) {
    const a0 = k * GOLDEN_ANGLE
    const r0 = k === 0 ? 0 : 0.7 + 0.4 * k
    const h = rng.pick(p.height)
    const drift: V3 = [rng.range(-2.5, 2.5), 0, rng.range(-2.5, 2.5)]
    const at = (t: number): V3 => [
      Math.cos(a0) * r0 + drift[0] * t * t + Math.sin(t * 7 + k * 2) * 0.5,
      h * t,
      Math.sin(a0) * r0 + drift[2] * t * t + Math.cos(t * 6 + k) * 0.5,
    ]
    const rows = tier ? 22 : 12
    stalk(
      b,
      Array.from({ length: rows + 1 }, (_, i) => {
        const t = i / rows
        return { p: at(t), r: lerp(0.17, 0.05, t), c: lerp3(c0, c1, t * 0.6), sway: p.sway * t * t * h, ao: lerp(0.5, 1, smoothstep(0, 0.3, t)) }
      }),
      tier ? 6 : 4,
    )
    const n = p.blades[tier]
    for (let i = 0; i < n; i++) {
      const t = 0.1 + 0.9 * ((i + rng.range(0, 0.6)) / n)
      const o = at(t)
      const a = i * GOLDEN_ANGLE + k
      const len = rng.pick(p.bladeLength) * (0.65 + 0.35 * Math.sin(t * Math.PI))
      const dir: V3 = [Math.cos(a), 0, Math.sin(a)]
      const side: V3 = [-Math.sin(a), 0, Math.cos(a)]
      const root = p.sway * t * t * h
      const tone = rng.range(-0.15, 0.2)
      if (p.bulb > 0) {
        const c = lerp3(c0, c1, 0.85)
        stalk(
          b,
          [0, 0.35, 0.75, 1].map((s, j) => ({ p: [o[0] + dir[0] * s * p.bulb * 2.4, o[1] + s * p.bulb * 0.9, o[2] + dir[2] * s * p.bulb * 2.4] as V3, r: [0.03, p.bulb * 0.62, p.bulb * 0.55, 0.03][j]!, c, sway: root })),
          tier ? 6 : 4,
        )
      }
      const seg = tier ? 7 : 4
      const pts: RibbonPoint[] = []
      for (let s = 0; s <= seg; s++) {
        const u = s / seg
        const reach = p.bulb * 2.2 + u * len
        const droop = u * u * len * rng.range(0.25, 0.45)
        const w = p.bladeWidth * 0.5 * Math.sin(Math.PI * clamp(0.08 + u * 0.92, 0, 1)) ** 0.7
        const ruffle = Math.sin(u * 14 + i) * 0.12
        pts.push({
          p: [o[0] + dir[0] * reach + side[0] * ruffle, o[1] + 0.4 * u * len - droop, o[2] + dir[2] * reach + side[2] * ruffle],
          side: [side[0] * Math.max(w, 0.01), ruffle * 0.7, side[2] * Math.max(w, 0.01)],
          c: lerp3(c0, c1, clamp(0.25 + u * 0.6 + tone + t * 0.2, 0, 1)),
          sway: root + p.sway * u * len * 0.9,
          ao: lerp(0.6, 1, u),
        })
      }
      ribbon(b, pts, 0.15, 1)
    }
  }
  return b.build()
}

/** Sword plants, anubias, lotus: broad leaves from one crown. */
export function rosette(p: Params<"rosette">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const b = new MeshBuilder()
  const c0 = hexLinear(p.color)
  const c1 = hexLinear(p.tip)
  const vein = hexLinear(p.vein)
  const n = p.leaves[tier]
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN_ANGLE
    const age = i / n
    const len = rng.pick(p.length) * (1 - 0.35 * age)
    const lean = lerp(p.lean[1], p.lean[0], age) * rng.range(0.85, 1.15)
    const dir: V3 = [Math.cos(a), 0, Math.sin(a)]
    const side: V3 = [-Math.sin(a), 0, Math.cos(a)]
    const seg = tier ? 9 : 5
    const tint = rng.range(-0.15, 0.2)
    const pts: RibbonPoint[] = []
    let x = 0
    let y = 0
    let ang = Math.PI / 2 - lean * 0.45
    for (let s = 0; s <= seg; s++) {
      const u = s / seg
      const blade = clamp((u - p.stem) / (1 - p.stem || 1), 0, 1)
      const w = u <= p.stem ? 0.05 : p.width * 0.5 * Math.sin(Math.PI * blade ** 0.75) ** 0.8 + 0.01
      pts.push({
        p: [dir[0] * x, y, dir[2] * x],
        side: [side[0] * w, Math.sin(u * 9 + i) * 0.04 * p.width, side[2] * w],
        c: lerp3(c0, c1, clamp(u * 0.6 + tint + age * 0.3, 0, 1)),
        sway: p.sway * u * len,
        ao: lerp(0.4, 1, smoothstep(0, 0.6, u)),
      })
      x += (Math.cos(ang) * len) / seg
      y += (Math.sin(ang) * len) / seg
      ang -= (lean * 0.9) / seg
    }
    ribbon(b, pts, p.fold, 0.75, vein)
  }
  return b.build()
}

/** Stem plants (rotala, ludwigia): whorls of small leaves up a stem. */
export function stem(p: Params<"stem">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const b = new MeshBuilder()
  const c0 = hexLinear(p.color)
  const c1 = hexLinear(p.tip)
  for (let k = 0; k < p.stems[tier]; k++) {
    const a0 = k * GOLDEN_ANGLE
    const r0 = p.root * Math.sqrt((k + 0.5) / p.stems[tier])
    const h = rng.pick(p.height) * (1 - 0.3 * (r0 / (p.root || 1)) ** 2)
    const lean: V3 = [Math.cos(a0) * 0.25, 0, Math.sin(a0) * 0.25]
    const at = (t: number): V3 => [Math.cos(a0) * r0 + lean[0] * t * h * 0.4, h * t, Math.sin(a0) * r0 + lean[2] * t * h * 0.4]
    stalk(b, [0, 0.5, 1].map((t) => ({ p: at(t), r: 0.05, c: lerp3(c0, c1, t * 0.7), sway: p.sway * t * t * h, ao: lerp(0.35, 1, t) })), 3)
    for (let w = 0; w < p.whorls; w++) {
      const t = (w + 1) / p.whorls
      const o = at(t)
      const size = lerp(p.leaf[1], p.leaf[0], t ** 2)
      for (let i = 0; i < p.perWhorl; i++) {
        const a = (i / p.perWhorl) * TAU + w * 0.9 + k
        const up = lerp(0.25, 0.8, t)
        const d: V3 = normalize([Math.cos(a), up, Math.sin(a)])
        const side: V3 = [-Math.sin(a), 0, Math.cos(a)]
        const c = lerp3(c0, c1, clamp(t * 1.1 + rng.range(-0.2, 0.2), 0, 1))
        const sway = p.sway * t * t * h
        const ao = lerp(0.4, 1, t)
        ribbon(
          b,
          [0, 0.5, 1].map((u) => ({
            p: [o[0] + d[0] * u * size, o[1] + d[1] * u * size - u * u * size * 0.25, o[2] + d[2] * u * size] as V3,
            side: [side[0] * size * [0.05, 0.2, 0.02][u * 2]!, 0, side[2] * size * [0.05, 0.2, 0.02][u * 2]!] as V3,
            c,
            sway,
            ao,
          })),
          0.1,
          0.8,
        )
      }
    }
  }
  return b.build()
}

/** Sea fan: a flat net of forking twigs across the current. */
export function fan(p: Params<"fan">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const b = new MeshBuilder()
  const c0 = hexLinear(p.color)
  const c1 = hexLinear(p.tip)
  const grow = (o: V3, ang: number, len: number, r: number, depth: number, total: number) => {
    const bend = rng.range(-0.18, 0.18)
    const e: V3 = [o[0] + Math.cos(ang + bend) * len, o[1] + Math.sin(ang + bend) * len, o[2] + rng.range(-0.08, 0.08) * len]
    const m: V3 = [(o[0] + e[0]) / 2, (o[1] + e[1]) / 2, (o[2] + e[2]) / 2 + rng.range(-0.05, 0.05)]
    const t = 1 - depth / total
    const far = (q: V3) => Math.hypot(q[0], q[1]) / p.radius
    stalk(
      b,
      [o, m, e].map((q, i) => ({ p: q, r: r * (1 - i * 0.12), c: lerp3(c0, c1, clamp(t + i * 0.08, 0, 1)), sway: p.sway * far(q) ** 2, glow: p.glow * t, ao: lerp(0.6, 1, t) })),
      3,
    )
    if (depth <= 0) return
    const n = depth > total - 2 ? 3 : 2
    for (let k = 0; k < n; k++) {
      const s = (k / (n - 1)) * 2 - 1
      const next = ang + s * (0.34 + 0.1 * rng.unit())
      const nl = len * rng.range(0.74, 0.92)
      if (Math.hypot(e[0], e[1]) + nl > p.radius * 1.08 || e[1] + Math.sin(next) * nl < 0.1) continue
      grow(e, next, nl, Math.max(p.twig[1], r * 0.72), depth - 1, total)
    }
  }
  grow([0, 0, 0], Math.PI / 2, p.radius * 0.2, p.twig[0], p.depth[tier], p.depth[tier])
  return b.build()
}

/** Anemones, tube worms, urchins: a crown of tapering tentacles. */
export function tentacles(p: Params<"tentacles">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const b = new MeshBuilder()
  const c0 = hexLinear(p.color)
  const c1 = hexLinear(p.tip)
  const cc = hexLinear(p.column_color)
  const lift = p.column
  stalk(
    b,
    [0, 0.4, 0.8, 1, 1.02].map((t, i) => ({ p: [0, t * Math.max(lift, p.base * 0.45), 0] as V3, r: p.base * [1.05, 0.82, 0.9, 1, 0.02][i]!, c: cc, sway: 0, ao: 0.45 + 0.5 * t })),
    tier ? 14 : 8,
  )
  const top = Math.max(lift, p.base * 0.45)
  const n = p.count[tier]
  for (let i = 0; i < n; i++) {
    const a = i * GOLDEN_ANGLE
    const q = Math.sqrt((i + 0.5) / n)
    const len = rng.pick(p.length) * (0.75 + 0.35 * q)
    const r = rng.pick(p.radius)
    const lean = q * p.spread
    const rows = tier ? 5 : 3
    const pts = Array.from({ length: rows + 1 }, (_, s) => {
      const t = s / rows
      const ang = lean * (0.55 + 0.75 * t) + rng.range(-0.06, 0.06)
      const out = p.base * 0.85 * q + Math.sin(ang) * len * t
      return {
        p: [Math.cos(a) * out, top + Math.cos(ang) * len * t, Math.sin(a) * out] as V3,
        r: r * (s === rows ? 0.35 + p.bulb : 1 - 0.55 * t),
        c: lerp3(c0, c1, t * t),
        sway: p.sway * t * t * len,
        glow: p.glow * t * t,
        ao: lerp(0.4, 1, t),
      }
    })
    const end = pts[rows]!
    pts.push({ ...end, p: [end.p[0], end.p[1] + end.r, end.p[2]], r: 0.004 })
    stalk(b, pts, tier ? 5 : 4)
  }
  return b.build()
}

/** Snail shells: a tapering tube wound up a cone. */
export function shell(p: Params<"shell">, seed: number, tier: Tier): MeshData {
  const b = new MeshBuilder()
  const c0 = hexLinear(p.color)
  const c1 = hexLinear(p.tip)
  const rows = tier ? 46 : 22
  stalk(
    b,
    Array.from({ length: rows + 1 }, (_, i) => {
      const t = i / rows
      const a = t * p.turns * TAU
      const r = p.radius * 0.62 * (1 - t) ** 1.25
      const rib = p.ribs > 0 ? 1 + 0.1 * Math.max(0, Math.sin(t * p.ribs * TAU)) : 1
      const band = 0.5 + 0.5 * noise3(seed, t * 22, 0, 0)
      // Lies on its side, mouth on the sand.
      return { p: [t * p.radius * 2.1 - p.radius, p.radius * 0.5 * (1 - t * 0.7) + Math.cos(a) * r, Math.sin(a) * r] as V3, r: Math.max(0.01, p.radius * 0.46 * (1 - t) ** 1.1 * rib), c: lerp3(c0, c1, band), sway: 0, ao: 0.9 }
    }),
    tier ? 10 : 6,
  )
  return b.build()
}
