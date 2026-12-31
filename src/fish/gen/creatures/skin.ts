/**
 * Paints a creature's skin into one small texture: a base colour plus the
 * layers its spec lists (countershading, bands, stripes, spots, gills...).
 *
 * Atlas: rows [0, BODY_V) are the body, u nose → tail, v back → belly (rays
 * and turtles split those rows into an upper and an under side); the last rows
 * are the eye as a ramp from pupil to rim.
 */
import { clamp, fbm3, hashString, hexSrgb, lerp3, noise3, smoothstep, type V3 } from "../field"
import type { CreatureSpec, SkinLayer, TurtleSpec } from "../schemas"

export interface SkinData {
  width: number
  height: number
  /** sRGB bytes. */
  rgba: Uint8Array
}

export const BODY_V = 0.9
/** Centre row of the eye ramp. */
export const EYE_V = 0.95

/** Where a texel sits on the animal. */
interface Spot {
  /** 0 nose .. 1 tail base. */
  t: number
  /** -1 belly .. 1 back. */
  y: number
  /** Surface coordinates in body lengths, for patterns that need true size. */
  px: number
  py: number
}

type Painter<K extends SkinLayer["kind"]> = (layer: Extract<SkinLayer, { kind: K }>, s: Spot, seed: number) => { color: string | V3; mix: number } | null

/** Nearest two cell centres of a jittered grid: [d1, d2]. */
function cells(seed: number, x: number, y: number): [number, number] {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  let d1 = 9
  let d2 = 9
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i + 0.5 + 0.42 * noise3(seed, (xi + i) * 1.7 + 0.3, (yi + j) * 1.9 + 0.7, 0.5)
      const cy = yi + j + 0.5 + 0.42 * noise3(seed ^ 991, (xi + i) * 1.3 + 0.9, (yi + j) * 2.1 + 0.2, 0.5)
      const d = Math.hypot(x - cx, y - cy)
      if (d < d1) {
        d2 = d1
        d1 = d
      } else if (d < d2) d2 = d
    }
  }
  return [d1, d2]
}

const PAINTERS: { [K in SkinLayer["kind"]]: Painter<K> } = {
  counter: (l, s) => ({ color: l.color, mix: l.strength * smoothstep(l.at + l.soft, l.at - l.soft, s.y) }),
  bands: (l, s, seed) => {
    const t = s.t + l.wobble * noise3(seed, s.py * 9, s.px * 3, 1.5)
    let d = 9
    for (const [centre, half, lean] of l.bands) d = Math.min(d, Math.abs(t - centre - lean * s.y) - half)
    if (!l.edge) return { color: l.color, mix: smoothstep(0.006, -0.006, d) }
    const w = l.edgeWidth ?? 0.01
    return { color: lerp3(hexSrgb(l.edge), hexSrgb(l.color), smoothstep(0.003, -0.004, d)), mix: smoothstep(w + 0.004, w - 0.004, d) }
  },
  stripe: (l, s) => {
    if (s.t < l.from || s.t > l.to) return null
    const u = (s.t - l.from) / (l.to - l.from)
    const y = l.y + l.bend * Math.sin(u * Math.PI)
    const w = l.width * Math.min(1, smoothstep(0, 0.12, u) + 0.2) * (0.35 + 0.65 * smoothstep(1, 0.7, u))
    return { color: l.color, mix: smoothstep(w + l.soft, w - l.soft, Math.abs(s.y - y)) }
  },
  spots: (l, s, seed) => {
    if (s.y < l.up) return null
    const [d] = cells(seed, s.px / l.size, s.py / l.size)
    const r = 0.5 * l.cover * (0.75 + 0.5 * (0.5 + 0.5 * noise3(seed ^ 5, s.px / l.size, s.py / l.size, 3)))
    return { color: l.color, mix: smoothstep(r + l.soft, r - l.soft, d) * smoothstep(l.up, l.up + 0.25, s.y) }
  },
  mottle: (l, s, seed) => ({ color: l.color, mix: l.strength * smoothstep(-0.25, 0.55, fbm3(seed, s.px / l.size, s.py / l.size, 0.5, 4)) }),
  region: (l, s) => ({ color: l.color, mix: l.strength * smoothstep(l.from - l.soft, l.from + l.soft, s.t) * smoothstep(l.to + l.soft, l.to - l.soft, s.t) }),
  gills: (l, s) => {
    let m = 0
    for (let i = 0; i < l.count; i++) {
      const v = (s.y - l.y) / l.height
      if (Math.abs(v) > 1) continue
      const x = l.at + i * l.gap + 0.012 * (1 - v * v)
      m = Math.max(m, smoothstep(0.0045, 0.0015, Math.abs(s.t - x)) * smoothstep(1, 0.7, Math.abs(v)))
    }
    return { color: l.color, mix: m * 0.85 }
  },
  cells: (l, s, seed) => {
    const [d1, d2] = cells(seed, s.px / l.size, s.py / l.size)
    return { color: l.color, mix: l.strength * smoothstep(l.line, l.line * 0.35, d2 - d1) }
  },
}

function paint(base: V3, layers: readonly SkinLayer[], s: Spot, seed: number): V3 {
  let c = base
  layers.forEach((l, i) => {
    const r = (PAINTERS[l.kind] as Painter<SkinLayer["kind"]>)(l as never, s, seed + i * 613)
    if (r && r.mix > 0) c = lerp3(c, typeof r.color === "string" ? hexSrgb(r.color) : r.color, clamp(r.mix, 0, 1))
  })
  return c
}

/** Turtle carapace: designed scute centres (spine row, side rows, rim). */
function scutes(spec: TurtleSpec, u: number, v: number, seed: number): V3 {
  const x = v * 1.02
  const z = u * 2 - 1
  let d1 = 9
  let d2 = 9
  let at: [number, number] = [0, 0]
  const test = (cx: number, cz: number, w: number) => {
    const d = Math.hypot((x - cx) * w, z - cz)
    if (d < d1) {
      d2 = d1
      d1 = d
      at = [cx, cz]
    } else if (d < d2) d2 = d
  }
  for (let i = 0; i < 5; i++) test(0, -0.78 + i * 0.39, 1)
  for (let i = 0; i < 4; i++) test(0.5, -0.6 + i * 0.4, 0.9)
  const rim = Math.hypot(x, z)
  const plate = hexSrgb(spec.shell.plate)
  const line = hexSrgb(spec.shell.line)
  const edge = hexSrgb(spec.shell.rim)
  const a = Math.atan2(z - at[1], x - at[0])
  const rays = 0.5 + 0.5 * noise3(seed ^ 31, Math.cos(a) * 5 + at[0] * 9, Math.sin(a) * 5 + at[1] * 9, d1 * 1.5)
  let c = lerp3(plate, edge, smoothstep(0.25, 0.8, rays) * smoothstep(0.02, 0.22, d1) * 0.75)
  c = lerp3(c, line, smoothstep(0.045, 0.012, d2 - d1))
  if (rim > 0.86) {
    const seg = Math.abs(((Math.atan2(z, x) / Math.PI) * 11) % 1)
    c = lerp3(lerp3(plate, edge, 0.35), line, smoothstep(0.1, 0.03, Math.min(seg, 1 - seg)))
    c = lerp3(c, line, smoothstep(0.02, 0.005, Math.abs(rim - 0.86)))
  }
  return c
}

/** The closed lips: a dark curve from the nose back and down. */
function mouthLine(length: number, s: Spot): number {
  if (length <= 0 || s.t > length) return 0
  const u = s.t / length
  return smoothstep(0.09, 0.02, Math.abs(s.y + 0.14 + 0.2 * u * u)) * smoothstep(1, 0.75, u)
}

export function paintSkin(id: string, spec: CreatureSpec, width: number, height: number): SkinData {
  const seed = hashString(id)
  const rgba = new Uint8Array(width * height * 4)
  const base = hexSrgb(spec.skin.base)
  const split = spec.plan === "ray" || spec.plan === "turtle"
  const eye = "eye" in spec ? hexSrgb(spec.eye.iris) : base
  const put = (x: number, y: number, c: V3) => {
    const o = (y * width + x) * 4
    rgba[o] = clamp(c[0], 0, 1) * 255
    rgba[o + 1] = clamp(c[1], 0, 1) * 255
    rgba[o + 2] = clamp(c[2], 0, 1) * 255
    rgba[o + 3] = 255
  }
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const t = (x + 0.5) / width
      if (v >= BODY_V) {
        put(x, y, eyeRamp(eye, t))
        continue
      }
      const bv = v / BODY_V
      if (!split) {
        const s: Spot = { t, y: Math.cos(bv * Math.PI), px: t, py: bv * 0.6 }
        const c = paint(base, spec.skin.layers, s, seed)
        put(x, y, lerp3(c, [c[0] * 0.12, c[1] * 0.1, c[2] * 0.1], spec.plan === "fish" ? mouthLine(spec.body.mouth, s) : 0))
        continue
      }
      const under = bv >= 0.5
      const s = under ? bv * 2 - 1 : bv * 2
      if (spec.plan === "turtle" && !under) {
        put(x, y, scutes(spec, t, s, seed))
        continue
      }
      // Turtles: the under rows are the scaly skin of head and flippers.
      const side = spec.plan === "turtle" ? 1 : under ? -1 : 1
      put(x, y, paint(base, spec.skin.layers, { t, y: side, px: t, py: s }, seed))
    }
  }
  return { width, height, rgba }
}

/** Pupil → iris → dark ring → pale rim. */
function eyeRamp(iris: V3, r: number): V3 {
  const pupil: V3 = [0.012, 0.014, 0.02]
  let c = lerp3(pupil, iris, smoothstep(0.3, 0.36, r))
  c = lerp3(c, [iris[0] * 0.35, iris[1] * 0.35, iris[2] * 0.35], smoothstep(0.52, 0.62, r))
  return lerp3(c, [0.05, 0.05, 0.06], smoothstep(0.62, 0.7, r))
}
