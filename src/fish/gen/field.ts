/**
 * Pure building blocks of the asset generators: seeded random stream, value
 * noise, signed-distance shapes and blends. Negative = inside.
 *
 * The approach (SDF fields meshed by surface nets, colour and occlusion baked
 * into vertices, every asset a JSON spec plus a seed) follows agent-engine's
 * `ae-propgen` crate; this is a TypeScript version so the tank needs no native
 * or WASM build. No three.js, DOM or clock in here: it runs in the worker and
 * in tests.
 */

export type V3 = [number, number, number]

export const TAU = Math.PI * 2
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0 || 1e-9), 0, 1)
  return t * t * (3 - 2 * t)
}
export function lerp3(a: V3, b: V3, t: number): V3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}
export function normalize(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2])
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 1, 0]
}
export function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/** FNV-1a: a stable 32-bit seed from a spec id. */
export function hashString(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Seeded stream (mulberry32). Same seed, same asset, on every machine. */
export class Rng {
  private s: number
  constructor(seed: number) {
    this.s = seed >>> 0
  }
  unit(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0
    let t = this.s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.unit()
  }
  pick(r: readonly [number, number]): number {
    return this.range(r[0], r[1])
  }
  /** Uniform direction on the sphere. */
  dir(): V3 {
    const y = this.range(-1, 1)
    const a = this.range(0, TAU)
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    return [r * Math.cos(a), y, r * Math.sin(a)]
  }
}

function lattice(seed: number, x: number, y: number, z: number): number {
  let h = seed ^ Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  h ^= h >>> 15
  return (h >>> 0) / 2147483648 - 1
}

/** Value noise in [-1, 1]; scalar arguments because it is the hot loop. */
export function noise3(seed: number, x: number, y: number, z: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  let u = x - xi
  let v = y - yi
  let w = z - zi
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  w = w * w * (3 - 2 * w)
  const c000 = lattice(seed, xi, yi, zi)
  const c100 = lattice(seed, xi + 1, yi, zi)
  const c010 = lattice(seed, xi, yi + 1, zi)
  const c110 = lattice(seed, xi + 1, yi + 1, zi)
  const c001 = lattice(seed, xi, yi, zi + 1)
  const c101 = lattice(seed, xi + 1, yi, zi + 1)
  const c011 = lattice(seed, xi, yi + 1, zi + 1)
  const c111 = lattice(seed, xi + 1, yi + 1, zi + 1)
  const x00 = c000 + (c100 - c000) * u
  const x10 = c010 + (c110 - c010) * u
  const x01 = c001 + (c101 - c001) * u
  const x11 = c011 + (c111 - c011) * u
  const y0 = x00 + (x10 - x00) * v
  const y1 = x01 + (x11 - x01) * v
  return y0 + (y1 - y0) * w
}

export function fbm3(seed: number, x: number, y: number, z: number, octaves: number): number {
  let sum = 0
  let amp = 0.5
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += noise3(seed + i * 7919, x, y, z) * amp
    norm += amp
    x *= 2.03
    y *= 2.03
    z *= 2.03
    amp *= 0.5
  }
  return sum / norm
}

/** Quadratic smooth union; k = blend width. */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b)
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
export function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k)
}

export function sdEllipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const k0 = Math.hypot(x / rx, y / ry, z / rz)
  const k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz))
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1
}

/** Capsule from a to b whose radius runs from ra to rb. */
export function sdCapsule(x: number, y: number, z: number, a: V3, b: V3, ra: number, rb: number): number {
  const bx = b[0] - a[0]
  const by = b[1] - a[1]
  const bz = b[2] - a[2]
  const px = x - a[0]
  const py = y - a[1]
  const pz = z - a[2]
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1e-9), 0, 1)
  const dx = px - bx * t
  const dy = py - by * t
  const dz = pz - bz * t
  // Not Math.hypot: it is many times slower, and this is the hot loop.
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t)
}

export function sdRoundBox(x: number, y: number, z: number, hx: number, hy: number, hz: number, r: number): number {
  const qx = Math.abs(x) - hx + r
  const qy = Math.abs(y) - hy + r
  const qz = Math.abs(z) - hz + r
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0))
  return out + Math.min(Math.max(qx, qy, qz), 0) - r
}

/** Smooth curve through [t, value] control points (monotone cubic, clamped ends). */
export function curve(points: ReadonlyArray<readonly [number, number]>): (t: number) => number {
  const n = points.length
  const d: number[] = []
  for (let i = 0; i < n - 1; i++) d.push((points[i + 1]![1] - points[i]![1]) / (points[i + 1]![0] - points[i]![0] || 1e-9))
  const m = points.map((_, i) => {
    if (i === 0) return d[0] ?? 0
    if (i === n - 1) return d[n - 2] ?? 0
    const a = d[i - 1]!
    const b = d[i]!
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  return (t) => {
    if (t <= points[0]![0]) return points[0]![1]
    if (t >= points[n - 1]![0]) return points[n - 1]![1]
    let i = 0
    while (i < n - 2 && t > points[i + 1]![0]) i++
    const [x0, y0] = points[i]!
    const [x1, y1] = points[i + 1]!
    const h = x1 - x0
    const s = (t - x0) / h
    const s2 = s * s
    const s3 = s2 * s
    return (2 * s3 - 3 * s2 + 1) * y0 + (s3 - 2 * s2 + s) * h * m[i]! + (3 * s2 - 2 * s3) * y1 + (s3 - s2) * h * m[i + 1]!
  }
}

/** #rrggbb → linear RGB (what vertex colours need). */
export function hexLinear(hex: string): V3 {
  const n = Number.parseInt(hex.slice(1), 16)
  const f = (b: number) => {
    const v = b / 255
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  return [f((n >> 16) & 255), f((n >> 8) & 255), f(n & 255)]
}

/** #rrggbb → sRGB 0..1 (what colour textures need). */
export function hexSrgb(hex: string): V3 {
  const n = Number.parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
