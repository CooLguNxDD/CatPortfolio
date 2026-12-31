/**
 * Creature bodies, one builder per body plan. All swim toward +Z with their
 * length centred on the origin. Every vertex carries motion weights, so one
 * vertex shader animates all plans (creatureMaterial.ts).
 */
import { GOLDEN_ANGLE, TAU, clamp, curve, hexLinear, lerp, lerp3, normalize, smoothstep, type V3 } from "../field"
import { MeshBuilder, type MeshData } from "../mesh"
import type { CreatureSpec, Fin, FishSpec, JellySpec, RaySpec, TurtleSpec } from "../schemas"
import type { Tier } from "../generators"
import { BODY_V, EYE_V } from "./skin"

export interface CreatureMesh {
  body: MeshData
  /** Membranes, drawn see-through and two-sided. */
  fins: MeshData
}

const WHITE: V3 = [1, 1, 1]
type Move = [number, number, number, number]

/** An eyeball set into the head; uv runs from pupil to rim. */
function addEye(b: MeshBuilder, c: V3, r: number, side: number, move: Move, tier: Tier): void {
  const rows = tier ? 9 : 6
  const cols = tier ? 16 : 10
  const start = b.count
  const out = normalize([side, 0.12, 0.3])
  const u = normalize([out[2], 0, -out[0]])
  const v: V3 = [out[1] * u[2] - out[2] * u[1], out[2] * u[0] - out[0] * u[2], out[0] * u[1] - out[1] * u[0]]
  for (let i = 0; i < rows; i++) {
    const p = (i / (rows - 1)) * Math.PI * 0.62
    for (let j = 0; j < cols; j++) {
      const a = (j / (cols - 1)) * TAU
      const n: V3 = [0, 1, 2].map((k) => out[k]! * Math.cos(p) + (u[k]! * Math.cos(a) + v[k]! * Math.sin(a)) * Math.sin(p)) as V3
      b.vertex({
        p: [c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r],
        n,
        c: WHITE,
        uv: [clamp(Math.sin(p) * 0.98, 0.01, 0.99) * (p > Math.PI / 2 ? 0 : 1) + (p > Math.PI / 2 ? 0.98 : 0), EYE_V],
        // thin = 1 marks "eye" for the body material: wet and unscaled.
        thin: 1,
        move,
      })
    }
  }
  b.grid(start, rows, cols, true)
}

// ---------------------------------------------------------------------------
// Fish and sharks
// ---------------------------------------------------------------------------

function fishBody(spec: FishSpec, tier: Tier): { b: MeshBuilder; at: FishAt } {
  const L = spec.length
  const back = curve(spec.body.back)
  const belly = curve(spec.body.belly)
  const width = curve(spec.body.width)
  const rows = tier ? 44 : 22
  const cols = tier ? 29 : 15
  const b = new MeshBuilder()
  const e = 2 / spec.body.square
  const ring = (t: number, a: number): V3 => {
    const s = Math.sin(a)
    const c = Math.cos(a)
    const x = Math.sign(s) * Math.abs(s) ** e * width(t)
    const y = c >= 0 ? Math.abs(c) ** e * back(t) : -(Math.abs(c) ** e) * belly(t)
    return [x * L, y * L, (0.5 - t) * L]
  }
  for (let i = 0; i < rows; i++) {
    // Denser rings at the nose, where the shape turns fastest.
    const u = i / (rows - 1)
    const t = u * u * 0.55 + u * 0.45
    for (let j = 0; j < cols; j++) {
      const a = (j / (cols - 1)) * TAU
      const half = a <= Math.PI ? a / Math.PI : 2 - a / Math.PI
      // Soft occlusion: under the belly and behind the gill cover.
      const ao = lerp(0.72, 1, 0.5 + 0.5 * Math.cos(a)) * (1 - 0.18 * smoothstep(0.03, 0, Math.abs(t - 0.27)))
      b.vertex({ p: ring(t, a), c: WHITE, ao, uv: [clamp(t, 0.002, 0.998), half * BODY_V * 0.996 + 0.001], move: [t, 0, 0, 0] })
    }
  }
  b.grid(0, rows, cols)
  b.smoothNormals()
  b.weldSeam(0, rows, cols)
  return { b, at: { L, back, belly, width, ring } }
}

interface FishAt {
  L: number
  back: (t: number) => number
  belly: (t: number) => number
  width: (t: number) => number
  ring: (t: number, a: number) => V3
}

interface RaySpan {
  base: V3
  tip: V3
  move: Move
  tipMove: Move
}

/** Fin edge → where each ray starts and ends. */
const FIN_PLACERS: Record<Fin["on"], (f: Fin, at: FishAt, side: number, u: number, h: number) => RaySpan> = {
  back: (f, at, _s, u, h) => {
    const t = lerp(f.from, f.to, u)
    const base: V3 = [0, at.back(t) * at.L * 0.94, (0.5 - t) * at.L]
    const reach = h * at.L
    return { base, tip: [0, base[1] + reach, base[2] - f.sweep * reach], move: [t, 0, 0, 0], tipMove: [t + f.sweep * h, 0, f.flutter, 0] }
  },
  belly: (f, at, _s, u, h) => {
    const t = lerp(f.from, f.to, u)
    const base: V3 = [0, -at.belly(t) * at.L * 0.94, (0.5 - t) * at.L]
    const reach = h * at.L
    return { base, tip: [0, base[1] - reach, base[2] - f.sweep * reach], move: [t, 0, 0, 0], tipMove: [t + f.sweep * h, 0, f.flutter, 0] }
  },
  tail: (f, at, _s, u, h) => {
    const k = u * 2 - 1
    const root = k >= 0 ? at.back(0.985) : at.belly(0.985)
    const base: V3 = [0, k * root * at.L * 0.95, (0.5 - 0.975) * at.L]
    const len = h * at.L * (1 - (f.fork ?? 0) * (1 - Math.abs(k) ** 1.25))
    return { base, tip: [0, k * f.sweep * at.L, base[2] - len], move: [0.98, 0, 0, 0], tipMove: [1 + h, 0, f.flutter, 0] }
  },
  side: (f, at, s, u, h) => {
    const t = lerp(f.from, f.to, u)
    const y = f.y ?? -0.2
    const a = Math.acos(clamp(y, -1, 1))
    const p = at.ring(t, a)
    const splay = f.splay ?? 0.6
    const reach = h * at.L
    // Soft-rayed fins open like a hand fan from a narrow base; sharks' don't.
    const open = (f.fan ?? 0) * (0.5 - u)
    const base: V3 = [s * Math.abs(p[0]) * 0.94, p[1] + open * 0.05 * at.L, p[2]]
    const out = Math.cos(open) * reach
    return {
      base,
      tip: [base[0] + s * Math.sin(splay) * out, base[1] + (Math.sin(open) - 0.18) * reach, base[2] - (Math.cos(splay) + f.sweep) * out],
      move: [t, 0, 0, 0],
      tipMove: [t, reach / at.L, f.flutter, 0],
    }
  },
  chest: (f, at, s, u, h) => {
    const t = lerp(f.from, f.to, u)
    const reach = h * at.L
    const splay = f.splay ?? 0.35
    const base: V3 = [s * at.width(t) * at.L * 0.35, -at.belly(t) * at.L * 0.9, (0.5 - t) * at.L]
    return { base, tip: [base[0] + s * Math.sin(splay) * reach, base[1] - Math.cos(splay) * reach, base[2] - f.sweep * reach], move: [t, 0, 0, 0], tipMove: [t, 0.3 * h, f.flutter, 0] }
  },
}
const PAIRED = new Set<Fin["on"]>(["side", "chest"])

function addFin(b: MeshBuilder, f: Fin, at: FishAt, tier: Tier): void {
  const profile = curve(f.height)
  const c0 = hexLinear(f.color)
  const c1 = hexLinear(f.edge)
  const cols = Math.max(5, Math.round(f.rays * (tier ? 1 : 0.5)) + 1)
  const rows = tier ? 7 : 4
  for (const side of PAIRED.has(f.on) ? [-1, 1] : [1]) {
    const start = b.count
    const from = b.idx.length
    for (let i = 0; i < rows; i++) {
      const v = i / (rows - 1)
      for (let j = 0; j < cols; j++) {
        const u = j / (cols - 1)
        const r = FIN_PLACERS[f.on](f, at, side, u, Math.max(0.004, profile(u)))
        // Rays bow a little, and the free edge ripples.
        const bow = Math.sin(v * Math.PI) * 0.06 * Math.hypot(r.tip[1] - r.base[1], r.tip[2] - r.base[2])
        const ripple = f.flutter * v * v * 0.035 * at.L * Math.sin(u * 11)
        b.vertex({
          p: [lerp(r.base[0], r.tip[0], v) + ripple, lerp(r.base[1], r.tip[1], v), lerp(r.base[2], r.tip[2], v) + bow],
          c: lerp3(c0, c1, smoothstep(0.55, 0.98, v)),
          ao: lerp(0.75, 1, v),
          thin: 1 - f.solid,
          uv: [u * f.rays, v],
          move: [lerp(r.move[0], r.tipMove[0], v), lerp(r.move[1], r.tipMove[1], v), lerp(r.move[2], r.tipMove[2], v * v), 0],
        })
      }
    }
    b.grid(start, rows, cols)
    b.smoothNormals(start, from)
  }
}

/** An open mouth: a black throat behind the first ring, and teeth around it. */
function addMaw(b: MeshBuilder, at: FishAt, teeth: number, tier: Tier): void {
  const cols = tier ? 21 : 11
  const start = b.count
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < cols; j++) {
      const p = at.ring(0, (j / (cols - 1)) * TAU)
      const k = [1, 0.8, 0.02][i]!
      b.vertex({ p: [p[0] * k, p[1] * k, p[2] - [0, 0.1, 0.16][i]! * at.L], n: [0, 0, 1], c: [0.02, 0.008, 0.01], ao: 0.2, uv: [0.5, 0.4], move: [0, 0, 0, 0] })
    }
  }
  b.grid(start, 3, cols, true)
  for (let i = 0; i < teeth; i++) {
    const a = ((i + 0.5) / teeth) * TAU
    const long = 0.05 + 0.05 * Math.abs(Math.sin(i * 5.3))
    const root = at.ring(0.004, a)
    const next = at.ring(0.004, a + 0.09)
    const tip: V3 = [root[0] * (1 - long * 3.2), root[1] * (1 - long * 3.2), root[2] + long * 0.5 * at.L]
    const s = b.count
    for (const p of [root, next, tip]) b.vertex({ p, n: [0, 0, 1], c: [30, 28, 24], uv: [0.5, 0.2], move: [0, 0, 0, 0] })
    b.tri(s, s + 1, s + 2)
    b.tri(s, s + 2, s + 1)
  }
}

function fish(spec: FishSpec, tier: Tier): CreatureMesh {
  const { b, at } = fishBody(spec, tier)
  const { eye, length: L } = spec
  const p = at.ring(eye.at, Math.acos(clamp(eye.y, -1, 1)))
  for (const s of [-1, 1]) addEye(b, [s * (Math.abs(p[0]) - eye.size * L * 0.5), p[1], p[2]], eye.size * L, s, [eye.at, 0, 0, 0], tier)
  if (spec.body.teeth) addMaw(b, at, spec.body.teeth, tier)
  const fins = new MeshBuilder()
  for (const f of spec.fins) addFin(fins, f, at, tier)
  if (spec.lure) {
    const c = hexLinear(spec.lure.color)
    const rows = 8
    const o: V3 = [0, at.back(0.16) * L, 0.34 * L]
    const pts = Array.from({ length: rows }, (_, i) => {
      const t = i / (rows - 1)
      return { p: [0, o[1] + Math.sin(t * 2.1) * spec.lure!.length * L * 0.75, o[2] + t * spec.lure!.length * L] as V3, r: 0.012 * L * (1 - t * 0.6), g: 0 }
    })
    const end = pts[rows - 1]!.p
    for (let i = 0; i <= 5; i++) {
      const a = (i / 5) * Math.PI
      pts.push({ p: [end[0], end[1], end[2] + (1 - Math.cos(a)) * spec.lure.size * L], r: Math.max(0.002, Math.sin(a) * spec.lure.size * L), g: 1 })
    }
    addTube(b, pts.map((q) => ({ p: q.p, r: q.r, c: q.g ? c : [0.3, 0.3, 0.3], glow: q.g, move: [0.1, 0, 0, 0] as Move, uv: [0.12, 0.3] as [number, number] })), 7)
  }
  return { body: b.build(), fins: fins.build() }
}

interface TubePoint {
  p: V3
  r: number
  c: V3
  glow?: number
  thin?: number
  move: Move
  uv: [number, number]
  /** Spread the skin around the tube by this much of v; 0 paints rings. */
  wrap?: number
}

function addTube(b: MeshBuilder, pts: TubePoint[], sides: number): void {
  const start = b.count
  const last = pts.length - 1
  pts.forEach((q, i) => {
    const a0 = pts[Math.max(0, i - 1)]!.p
    const a1 = pts[Math.min(last, i + 1)]!.p
    const t = normalize([a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]])
    const u = normalize(Math.abs(t[0]) > 0.9 ? [-t[1], t[0], 0] : [0, t[2], -t[1]])
    const v: V3 = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]]
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * TAU
      const n: V3 = [0, 1, 2].map((k) => u[k]! * Math.cos(a) + v[k]! * Math.sin(a)) as V3
      b.vertex({ p: [q.p[0] + n[0] * q.r, q.p[1] + n[1] * q.r, q.p[2] + n[2] * q.r], n, c: q.c, glow: q.glow ?? 0, thin: q.thin ?? 0, move: q.move, uv: [q.uv[0], q.uv[1] + (q.wrap ?? 0) * Math.abs((s / sides) * 2 - 1)] })
    }
  })
  b.grid(start, pts.length, sides + 1)
}

// ---------------------------------------------------------------------------
// Rays
// ---------------------------------------------------------------------------

function ray(spec: RaySpec, tier: Tier): CreatureMesh {
  const L = spec.length
  const lead = curve(spec.wing.lead)
  const trail = curve(spec.wing.trail)
  const b = new MeshBuilder()
  const cols = tier ? 61 : 31
  const rows = tier ? 17 : 10
  for (const top of [1, -1]) {
    const start = b.count
    const from = b.idx.length
    for (let i = 0; i < rows; i++) {
      const c = i / (rows - 1)
      for (let j = 0; j < cols; j++) {
        const s = (j / (cols - 1)) * 2 - 1
        const w = Math.abs(s)
        const z = lerp(lead(w), trail(w), c)
        const foil = Math.sin(Math.PI * c ** 0.62) ** 0.75
        const bulge = Math.exp(-((s / 0.17) ** 2)) * 1.5
        const thick = spec.wing.thick * foil * ((1 - w) ** 0.8 * 0.6 + bulge * (top > 0 ? 1 : 0.6))
        const lift = spec.wing.tip * w ** 2.4
        b.vertex({
          p: [s * spec.wing.span * L, (top * thick + lift) * L, z * L],
          c: WHITE,
          ao: top > 0 ? 1 : 0.8,
          uv: [clamp(0.5 - z, 0.01, 0.99), (top > 0 ? 0 : 0.5 * BODY_V) + w * 0.49 * BODY_V + 0.004],
          move: [clamp(0.5 - z, 0, 1) * 0.35, w ** 1.35, 0, 0],
        })
      }
    }
    b.grid(start, rows, cols, top < 0)
    b.smoothNormals(start, from)
  }
  // Cephalic fins curl forward beside the mouth.
  if (spec.horns > 0) {
    for (const s of [-1, 1]) {
      const pts: TubePoint[] = Array.from({ length: 7 }, (_, i) => {
        const t = i / 6
        return {
          p: [s * (0.115 - 0.035 * t * t) * L, (-0.02 - 0.05 * t) * L, (lead(0.1) - 0.03 + t * spec.horns) * L],
          r: lerp(0.034, 0.008, t) * L,
          c: WHITE,
          move: [0, 0.02, 0, 0],
          uv: [0.08, 0.05],
        }
      })
      addTube(b, pts, 7)
    }
  }
  if (spec.tail > 0) {
    const pts: TubePoint[] = Array.from({ length: 12 }, (_, i) => {
      const t = i / 11
      return { p: [0, 0.01 * L, (trail(0) + 0.05 - t * spec.tail) * L], r: lerp(0.022, 0.003, t) * L, c: WHITE, move: [0.5 + t * 0.9, 0, 0, 0], uv: [0.9, 0.04] }
    })
    addTube(b, pts, 6)
  }
  const { eye } = spec
  for (const s of [-1, 1]) addEye(b, [s * 0.128 * L, 0.012 * L, (0.5 - eye.at) * L], eye.size * L, s, [0, 0.03, 0, 0], tier)
  return { body: b.build(), fins: new MeshBuilder().build() }
}

// ---------------------------------------------------------------------------
// Turtles
// ---------------------------------------------------------------------------

function turtle(spec: TurtleSpec, tier: Tier): CreatureMesh {
  const L = spec.length
  const W = spec.shell.width
  const H = spec.shell.height
  const b = new MeshBuilder()
  const rows = tier ? 16 : 9
  const cols = tier ? 41 : 21
  // Shell length is 0.72 of the animal; the outline narrows toward the tail.
  const half = 0.36
  const mid = -0.04
  for (const top of [1, -1]) {
    const start = b.count
    const from = b.idx.length
    for (let i = 0; i < rows; i++) {
      const r = i / (rows - 1)
      for (let j = 0; j < cols; j++) {
        const a = (j / (cols - 1)) * TAU
        const fz = Math.cos(a) * r
        const narrow = 1 - 0.26 * smoothstep(0.1, -1, fz)
        const x = Math.sin(a) * r * W * narrow
        const dome = top > 0 ? H * (1 - r ** 2.3) ** 0.72 + 0.012 * (1 - Math.abs((r - 0.86) / 0.14)) * smoothstep(0.7, 0.86, r) : -H * 0.42 * (1 - r ** 3)
        b.vertex({
          p: [x * L, dome * L, (mid + fz * half) * L],
          c: top > 0 ? WHITE : hexLinear(spec.belly),
          ao: top > 0 ? 1 : 0.7,
          uv: top > 0 ? [0.5 - fz * 0.5, clamp(Math.abs(Math.sin(a) * r), 0, 0.99) * 0.49 * BODY_V + 0.002] : [0.5, 0.7 * BODY_V],
          move: [0.3, 0, 0, 0],
        })
      }
    }
    b.grid(start, rows, cols, top > 0)
    b.smoothNormals(start, from)
    b.weldSeam(start, rows, cols)
  }
  const skinUv = (u: number, v: number): [number, number] => [clamp(u, 0.01, 0.99), (0.51 + 0.47 * clamp(v, 0, 1)) * BODY_V]
  // Neck and head.
  const hr = spec.head
  const nose = 0.5
  addTube(
    b,
    [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 0.95, 1].map((t) => ({
      p: [0, (0.02 + 0.03 * t) * L, lerp(half + mid - 0.08, nose, t) * L] as V3,
      r: L * hr * [0.75, 0.72, 0.7, 0.8, 0.98, 1, 0.8, 0.45, 0.04][Math.round(t * 8.01)]!,
      c: WHITE,
      move: [0.05, 0, 0, 0] as Move,
      uv: skinUv(t * 0.45, 0.02),
      wrap: 0.44 * BODY_V,
    })),
    tier ? 14 : 8,
  )
  for (const s of [-1, 1]) addEye(b, [s * hr * 0.68 * L, (0.05 + hr * 0.3) * L, (nose - hr * 0.95) * L], spec.eye.size * L, s, [0.05, 0, 0, 0], tier)
  // Flippers: long wings in front, short rudders behind.
  const flipper = (s: number, z0: number, len: number, back: number, chord: number, weight: number) => {
    const n = tier ? 13 : 7
    const m = tier ? 9 : 5
    for (const face of [1, -1]) {
      const start = b.count
      const from = b.idx.length
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1)
        const w = chord * (1 - t) ** 0.45 * (0.65 + 0.75 * Math.sin(Math.min(1, t * 1.7) * Math.PI * 0.62)) + 0.002
        const cx = (W * 0.62 + t * len * Math.cos(back * t)) * s
        const cz = z0 - t * len * Math.sin(back) * (0.35 + 0.65 * t)
        for (let j = 0; j < m; j++) {
          const q = (j / (m - 1)) * 2 - 1
          const y = -0.02 - 0.05 * t + face * 0.02 * (1 - q * q) ** 0.6 * (1 - t * 0.75)
          b.vertex({
            p: [cx * L, y * L, (cz - q * w * 0.5) * L],
            c: WHITE,
            ao: face > 0 ? 1 : 0.75,
            uv: skinUv(0.5 + t * 0.48, 0.5 + q * 0.45),
            move: [0.2, weight * t ** 1.15, 0.25 * t, 0],
          })
        }
      }
      b.grid(start, n, m, face * s > 0)
      b.smoothNormals(start, from)
    }
  }
  for (const s of [-1, 1]) {
    flipper(s, 0.2, spec.flipper.front, 0.75, spec.flipper.chord, 1)
    flipper(s, -0.27, spec.flipper.back, 1.05, spec.flipper.chord * 0.8, 0.3)
  }
  return { body: b.build(), fins: new MeshBuilder().build() }
}

// ---------------------------------------------------------------------------
// Jellyfish (all membrane)
// ---------------------------------------------------------------------------

function jelly(spec: JellySpec, tier: Tier): CreatureMesh {
  const L = spec.length
  const { bell, arms, tentacles } = spec
  const R = bell.radius * L
  const H = bell.height * L
  const c0 = hexLinear(spec.skin.base)
  const c1 = hexLinear(spec.rim)
  const b = new MeshBuilder()
  const rows = tier ? 18 : 10
  const cols = tier ? 49 : 25
  // Outer bell, then the inner floor: two skins give the bell its thickness.
  for (const inner of [0, 1]) {
    const start = b.count
    const from = b.idx.length
    for (let i = 0; i < rows; i++) {
      const t = i / (rows - 1)
      for (let j = 0; j < cols; j++) {
        const a = (j / (cols - 1)) * TAU
        const lobe = 1 + 0.045 * smoothstep(0.75, 1, t) * Math.cos(a * bell.lobes)
        const p = t * Math.PI * 0.56
        const r = Math.sin(p) * R * lobe * (inner ? 0.9 : 1)
        const y = Math.cos(p) * H * (inner ? 0.52 : 1) - (inner ? 0 : 0.05 * H * smoothstep(0.8, 1, t))
        const stripe = 0.5 + 0.5 * Math.cos(a * bell.lobes)
        b.vertex({
          p: [Math.cos(a) * r, y, Math.sin(a) * r],
          c: lerp3(c0, c1, clamp(smoothstep(0.7, 1, t) + stripe * 0.35 * t, 0, 1)),
          glow: spec.skin.glow * (0.35 + 0.65 * smoothstep(0.75, 1, t) + stripe * 0.25 * t),
          thin: inner ? 0.75 : 0.45,
          uv: [0, 0.5],
          move: [0, 0, 0, smoothstep(0.15, 1, t)],
        })
      }
    }
    b.grid(start, rows, cols, inner === 0)
    b.smoothNormals(start, from)
    b.weldSeam(start, rows, cols)
  }
  const strand = (a: number, r0: number, len: number, w: number, frill: number, glow: number) => {
    const n = tier ? 22 : 11
    const start = b.count
    const from = b.idx.length
    const side: V3 = [-Math.sin(a), 0, Math.cos(a)]
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1)
      const y = -0.02 * H - t * len * L
      const ruffle = frill * Math.sin(t * 26 + a * 3) * (1 - t)
      const width = w * L * (1 - t * 0.85)
      const r = r0 * (1 - 0.35 * t)
      for (const s of [-1, 0, 1]) {
        b.vertex({
          p: [Math.cos(a) * (r + ruffle * L * Math.abs(s)) + side[0] * width * s, y + ruffle * 0.4 * L * s, Math.sin(a) * (r + ruffle * L * Math.abs(s)) + side[2] * width * s],
          c: lerp3(c1, c0, t),
          glow: glow * (1 - t * 0.7),
          thin: 0.6,
          uv: [0, 0.5],
          move: [t * len, 0, t, 0.5 * (1 - t)],
        })
      }
    }
    b.grid(start, n, 3)
    b.smoothNormals(start, from)
  }
  for (let i = 0; i < arms.count; i++) strand((i / arms.count) * TAU, R * 0.2, arms.length, 0.06, arms.frill, spec.skin.glow * 0.6)
  for (let i = 0; i < tentacles.count; i++) strand(i * GOLDEN_ANGLE, R * 0.95, tentacles.length * (0.7 + 0.3 * Math.abs(Math.sin(i * 7.1))), 0.007, 0, spec.skin.glow)
  return { body: new MeshBuilder().build(), fins: b.build() }
}

const PLANS: { [K in CreatureSpec["plan"]]: (spec: Extract<CreatureSpec, { plan: K }>, tier: Tier) => CreatureMesh } = { fish, ray, turtle, jelly }

export function buildCreature(spec: CreatureSpec, tier: Tier): CreatureMesh {
  return (PLANS[spec.plan] as (s: CreatureSpec, t: Tier) => CreatureMesh)(spec, tier)
}
