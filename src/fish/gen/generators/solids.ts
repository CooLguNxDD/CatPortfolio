/** Solid props: a distance field per shape, meshed and shaded by surface.ts. */
import {
  GOLDEN_ANGLE,
  Rng,
  TAU,
  clamp,
  fbm3,
  hexLinear,
  lerp3,
  noise3,
  normalize,
  sdCapsule,
  sdEllipsoid,
  sdRoundBox,
  smax,
  smin,
  smoothstep,
  type V3,
} from "../field"
import type { MeshData } from "../mesh"
import type { Field } from "../nets"
import type { Params } from "../schemas"
import { meshField } from "../surface"

export type Tier = 0 | 1
type Octaves = ReadonlyArray<readonly [number, number]>

export function displace(seed: number, octaves: Octaves): Field {
  return (x, y, z) => {
    let d = 0
    for (let i = 0; i < octaves.length; i++) {
      const [w, a] = octaves[i]!
      d += a * noise3(seed + i * 131, x / w, y / w, z / w)
    }
    return d
  }
}

function pad(size: V3, by: number): { lo: V3; hi: V3 } {
  return {
    lo: [-size[0] / 2 - by, -by, -size[2] / 2 - by],
    hi: [size[0] / 2 + by, size[1] + by, size[2] / 2 + by],
  }
}
const longest = (s: V3) => Math.max(s[0], s[1], s[2])

/** Boulder: convex plane hulls, blended, bedded in layers and roughened. */
export function rock(p: Params<"rock">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const h: V3 = [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2]
  const blocks = Array.from({ length: p.blocks }, (_, b) => {
    const s = b === 0 ? 1 : rng.range(0.45, 0.75)
    const room = 1 - s
    const c: V3 = [rng.range(-1, 1) * room * h[0], h[1] * 0.8 + rng.range(-0.8, 0.7) * room * h[1], rng.range(-1, 1) * room * h[2]]
    const spin = rng.range(0, TAU)
    const planes = Array.from({ length: p.planes }, (_, k) => {
      const y = 1 - (2 * (k + 0.5)) / p.planes
      const r = Math.sqrt(1 - y * y)
      const a = spin + GOLDEN_ANGLE * k
      const j = rng.dir()
      const n = normalize([r * Math.cos(a) + j[0] * 0.35, y + j[1] * 0.35, r * Math.sin(a) + j[2] * 0.35])
      const support = Math.hypot(n[0] * h[0], n[1] * h[1], n[2] * h[2]) * s
      return { n, d: support * rng.range(0.78, 0.98) }
    })
    return { c, planes }
  })
  const rough = displace(seed, p.octaves)
  const tilt = rng.range(-0.25, 0.25)
  const f: Field = (x, y, z) => {
    let d = 1e9
    for (const b of blocks) {
      let q = -1e9
      for (const pl of b.planes) {
        const v = pl.n[0] * (x - b.c[0]) + pl.n[1] * (y - b.c[1]) + pl.n[2] * (z - b.c[2]) - pl.d
        q = p.round > 0 ? smax(q, v, p.round) : Math.max(q, v)
      }
      d = smin(d, q, p.round * 1.5)
    }
    d += rough(x, y, z)
    if (p.strata) {
      const [gap, depth] = p.strata
      const s = (y + x * tilt + noise3(seed ^ 77, x / 6, y / 6, z / 6) * gap * 0.6) / gap
      const g = Math.abs(s - Math.round(s))
      d += depth * smoothstep(0.22, 0.02, g)
    }
    return d
  }
  const box = pad(p.size, longest(p.size) * 0.08)
  return meshField(f, { ...box, cell: longest(p.size) / p.cells[tier], seed, surface: p.surface })
}

interface Limb {
  a: V3
  b: V3
  ra: number
  rb: number
}

function growLimbs(p: Params<"branch">, rng: Rng): Limb[] {
  const limbs: Limb[] = []
  const grow = (from: V3, dir: V3, len: number, r: number, depth: number) => {
    let at = from
    let d = dir
    const steps = 2
    const r1 = depth === 0 ? p.radius[1] : r * 0.8
    for (let s = 0; s < steps; s++) {
      const j = rng.dir()
      d = normalize([d[0] + j[0] * p.kink, d[1] + j[1] * p.kink * 0.5 + p.lift * 0.25, d[2] + j[2] * p.kink])
      const to: V3 = [at[0] + (d[0] * len) / steps, Math.max(0.02, at[1] + (d[1] * len) / steps), at[2] + (d[2] * len) / steps]
      limbs.push({ a: at, b: to, ra: r + ((r1 - r) * s) / steps, rb: r + ((r1 - r) * (s + 1)) / steps })
      at = to
    }
    if (depth === 0) return
    const forks = Math.round(rng.pick(p.forks))
    const spin = rng.range(0, TAU)
    for (let k = 0; k < forks; k++) {
      const a = spin + (k / forks) * TAU + rng.range(-0.4, 0.4)
      const side = normalize([Math.cos(a), 0.1, Math.sin(a)])
      const nd = normalize([d[0] + side[0] * p.spread, d[1] + side[1] * p.spread + p.lift * 0.4, d[2] + side[2] * p.spread])
      grow(at, nd, len * p.shrink * rng.range(0.8, 1.15), r1, depth - 1)
    }
  }
  for (let i = 0; i < p.roots; i++) {
    const a = i * GOLDEN_ANGLE + rng.range(-0.3, 0.3)
    const out = p.roots === 1 ? 0.12 : p.spread * (0.45 + 0.55 * Math.sqrt((i + 0.5) / p.roots))
    grow([Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15], normalize([Math.cos(a) * out, p.lift, Math.sin(a) * out]), rng.pick(p.length), p.radius[0], p.depth)
  }
  return limbs
}

/**
 * All limbs melted together, exact up to `reach` and flat beyond it. A grid
 * remembers which limbs can matter where, so a bush of hundreds costs a few
 * capsules per sample.
 */
function limbField(limbs: readonly Limb[], blend: number, reach: number): Field {
  const size = reach + blend
  const around = size * (1 + Math.sqrt(3) / 2)
  const grid = new Map<number, readonly Limb[]>()
  const near = (x: number, y: number, z: number): readonly Limb[] => {
    const i = Math.floor(x / size)
    const j = Math.floor(y / size)
    const k = Math.floor(z / size)
    const key = ((i + 512) * 1024 + j + 512) * 1024 + k + 512
    const known = grid.get(key)
    if (known) return known
    const list = limbs.filter((l) => sdCapsule((i + 0.5) * size, (j + 0.5) * size, (k + 0.5) * size, l.a, l.b, l.ra, l.rb) < around)
    grid.set(key, list)
    return list
  }
  return (x, y, z) => {
    let d = 1e9
    for (const l of near(x, y, z)) d = smin(d, sdCapsule(x, y, z, l.a, l.b, l.ra, l.rb), blend)
    return Math.min(d, reach)
  }
}

/** Staghorn and bush corals, driftwood: forked limbs melted into one skin. */
export function branch(p: Params<"branch">, seed: number, tier: Tier): MeshData {
  const limbs = growLimbs(p, new Rng(seed))
  const lo: V3 = [1e9, 0, 1e9]
  const hi: V3 = [-1e9, 0, -1e9]
  const margin = p.radius[0] * 1.6 + p.knob[1] * 2
  for (const l of limbs) {
    for (const q of [l.a, l.b]) {
      for (let c = 0; c < 3; c++) {
        lo[c] = Math.min(lo[c]!, q[c]! - margin)
        hi[c] = Math.max(hi[c]!, q[c]! + margin)
      }
    }
  }
  lo[1] = -p.radius[0]
  const cell = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / p.cells[tier]
  // Far enough for the mesher's skip test, the occlusion probes and the bumps.
  const skin = limbField(limbs, p.blend, Math.max(cell * 6, p.surface.occlusion[0] * 3, p.knob[1] * 4))
  const f: Field = (x, y, z) => {
    const d = skin(x, y, z)
    // Bumps only matter near the skin; far samples skip the noise.
    return d < p.knob[1] * 4 && p.knob[1] > 0 ? d + p.knob[1] * noise3(seed, x / p.knob[0], y / p.knob[0], z / p.knob[0]) : d
  }
  return meshField(f, { lo, hi, cell, seed, surface: p.surface })
}

/** Table coral: rippled plates on a stalk. */
export function plate(p: Params<"plate">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const tiers = Array.from({ length: p.tiers }, (_, i) => {
    const t = p.tiers === 1 ? 1 : i / (p.tiers - 1)
    const a = rng.range(0, TAU)
    const off = p.tiers === 1 ? 0 : p.radius * 0.28 * (1 - t * 0.4)
    return { x: Math.cos(a) * off, z: Math.sin(a) * off, y: p.height * (0.45 + 0.55 * t), r: p.radius * (1 - 0.32 * t * (p.tiers > 1 ? 1 : 0)) * rng.range(0.85, 1), tx: rng.range(-0.12, 0.12), tz: rng.range(-0.12, 0.12) }
  })
  const f: Field = (x, y, z) => {
    let d = 1e9
    for (const t of tiers) {
      const dx = x - t.x
      const dz = z - t.z
      const a = Math.atan2(dz, dx)
      const r = Math.hypot(dx, dz)
      const rim = t.r * (1 + 0.14 * noise3(seed ^ 9, Math.cos(a) * 2.2 + t.y, Math.sin(a) * 2.2, 0.5))
      const lift = (r / t.r) ** 2 * p.height * 0.12 + dx * t.tx + dz * t.tz + p.ripple * noise3(seed ^ 5, dx / 1.4, t.y, dz / 1.4) * (r / t.r)
      const thick = p.thick * (1.25 - 0.8 * clamp(r / rim, 0, 1))
      const slab = Math.max(Math.abs(y - t.y - lift) - thick, r - rim) * 0.8
      d = smin(d, slab, p.thick * 0.8)
      d = smin(d, sdCapsule(x, y, z, [t.x * 0.35, 0, t.z * 0.35], [t.x, t.y, t.z], p.radius * 0.17, p.radius * 0.26), p.radius * 0.16)
    }
    return d < 0.5 ? d - 0.07 * Math.abs(noise3(seed ^ 3, x * 3.1, y * 3.1, z * 3.1)) : d
  }
  const w = p.radius * 1.5
  return meshField(f, { lo: [-w, -0.2, -w], hi: [w, p.height * 1.4 + p.thick * 2, w], cell: (w * 2) / p.cells[tier], seed, surface: p.surface })
}

/** Brain coral: a dome carved by wandering grooves. */
export function brain(p: Params<"brain">, seed: number, tier: Tier): MeshData {
  const [spacing, depth] = p.groove
  const gap = spacing / Math.PI
  const valley = hexLinear(p.valley)
  const r: V3 = [p.size[0] / 2, p.size[1], p.size[2] / 2]
  const maze = (x: number, y: number, z: number) => {
    const w = fbm3(seed ^ 21, x / (gap * 3), y / (gap * 3), z / (gap * 3), 2) * 2.6
    const n = Math.sin((x + w * gap) / gap) + Math.sin((y - w * gap) / gap) + Math.sin((z + w * gap * 0.7) / gap)
    return smoothstep(0.55, 0, Math.abs(n))
  }
  const f: Field = (x, y, z) => {
    const d = sdEllipsoid(x, y, z, r[0], r[1], r[2]) + 0.12 * r[0] * noise3(seed, x / r[0], y / r[1], z / r[2])
    return Math.abs(d) < 1 ? d + depth * maze(x, y, z) : d
  }
  return meshField(f, {
    ...pad(p.size, longest(p.size) * 0.12),
    lo: [-r[0] * 1.2, -0.15, -r[2] * 1.2],
    cell: longest(p.size) / p.cells[tier],
    seed,
    surface: p.surface,
    paint: ([x, y, z], _n, c) => lerp3(c, valley, maze(x, y, z) * 0.9),
  })
}

/** Tube sponges and barrel sponges: open cups. */
export function tubes(p: Params<"tubes">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const list = Array.from({ length: p.count }, (_, i) => {
    const a = i * GOLDEN_ANGLE
    const o = p.spread * Math.sqrt(i / Math.max(1, p.count))
    const h = rng.pick(p.height) * (1 - 0.35 * Math.sqrt(i / Math.max(1, p.count)))
    const lean = p.lean * (0.4 + o)
    const base: V3 = [Math.cos(a) * o * 0.6, 0, Math.sin(a) * o * 0.6]
    return { a: base, b: [base[0] + Math.cos(a) * lean, h, base[2] + Math.sin(a) * lean] as V3, r: rng.pick(p.radius) }
  })
  const f: Field = (x, y, z) => {
    let d = 1e9
    for (const t of list) {
      const top = t.r * (1 + p.flare)
      const axis: V3 = [t.b[0] - t.a[0], t.b[1] - t.a[1], t.b[2] - t.a[2]]
      const l = Math.hypot(axis[0], axis[1], axis[2])
      const s = ((x - t.b[0]) * axis[0] + (y - t.b[1]) * axis[1] + (z - t.b[2]) * axis[2]) / l
      const mid: V3 = [t.a[0] + axis[0] * 0.3, t.a[1] + axis[1] * 0.3, t.a[2] + axis[2] * 0.3]
      const over: V3 = [t.b[0] + axis[0] * 0.4, t.b[1] + axis[1] * 0.4, t.b[2] + axis[2] * 0.4]
      // Each tube is cut flat at its rim and bored out before it joins the clump.
      const wall = smax(sdCapsule(x, y, z, t.a, t.b, t.r * 0.7, top), s - top * 0.25, 0.08)
      d = smin(d, smax(wall, -sdCapsule(x, y, z, mid, over, t.r * 0.3, top - p.wall), 0.06), 0.1)
    }
    return d < 0.6 ? d + 0.05 * noise3(seed, x * 2.4, y * 1.1, z * 2.4) : d
  }
  const reach = p.spread + p.lean * (0.4 + p.spread) + p.radius[1] * (1.5 + p.flare)
  const hTop = p.height[1] + p.radius[1]
  return meshField(f, { lo: [-reach, -0.4, -reach], hi: [reach, hTop, reach], cell: Math.max(reach * 2, hTop) / p.cells[tier], seed, surface: p.surface })
}

/** Fluted temple column, standing or fallen, whole or broken. */
export function column(p: Params<"column">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const top = p.height * (1 - p.broken * 0.75)
  const breakTilt: V3 = normalize([rng.range(-0.5, 0.5), 1, rng.range(-0.5, 0.5)])
  const rough = displace(seed, p.octaves)
  const stand: Field = (x, y, z) => {
    const r = Math.hypot(x, z)
    const a = Math.atan2(z, x)
    const taper = p.radius * (1 - 0.14 * (y / p.height))
    const flute = p.flutes > 0 ? p.radius * 0.07 * Math.abs(Math.sin((a * p.flutes) / 2)) : 0
    const joint = Math.abs(y / (p.height / 5) - Math.round(y / (p.height / 5))) * (p.height / 5)
    let d = Math.max(r - (taper - p.radius * 0.07 + flute) + p.radius * 0.05 * smoothstep(0.14, 0, joint), -y)
    d = Math.min(d, sdRoundBox(x, y - p.radius * 0.18, z, p.radius * 1.32, p.radius * 0.2, p.radius * 1.32, 0.08))
    d = Math.min(d, Math.max(r - p.radius * 1.16, Math.abs(y - p.radius * 0.52) - p.radius * 0.16))
    if (p.capital && p.broken === 0) {
      const cy = y - top + p.radius * 0.5
      d = smin(d, Math.max(r - p.radius * (0.9 + 0.5 * clamp(cy / p.radius + 0.5, 0, 1)), Math.abs(cy) - p.radius * 0.45), 0.1)
      d = Math.min(d, sdRoundBox(x, y - top + p.radius * 0.02, z, p.radius * 1.45, p.radius * 0.18, p.radius * 1.45, 0.06))
    }
    const jag = p.broken > 0 ? 0.5 * noise3(seed ^ 4, x * 1.4, 0, z * 1.4) * p.radius : 0
    const cut = breakTilt[0] * x + breakTilt[1] * (y - top) + breakTilt[2] * z + jag
    return smax(d, cut, 0.06) + rough(x, y, z)
  }
  const cell = p.height / p.cells[tier]
  const w = p.radius * 1.7
  if (!p.lying) return meshField(stand, { lo: [-w, -0.3, -w], hi: [w, top + p.radius * 0.8, w], cell, seed, surface: p.surface })
  // A fallen drum lies along x, half sunk.
  const lying: Field = (x, y, z) => stand(z, x + top / 2, y - p.radius * 0.7)
  return meshField(lying, { lo: [-top / 2 - w * 0.5, -0.3, -w], hi: [top / 2 + w, p.radius * 2.6, w], cell, seed, surface: p.surface })
}

/** Stone arch of separate voussoirs on two piers. */
export function arch(p: Params<"arch">, seed: number, tier: Tier): MeshData {
  const rough = displace(seed, p.octaves)
  const R = p.span / 2 + p.thick / 2
  const spring = p.height - R
  const n = Math.max(5, Math.round((Math.PI * R) / p.block))
  const missing = Math.round(n * p.broken * 0.6)
  const f: Field = (x, y, z) => {
    let d: number
    if (y > spring) {
      const r = Math.hypot(x, y - spring)
      const a = Math.atan2(y - spring, x)
      const s = (a / Math.PI) * n
      const i = Math.floor(s)
      const g = Math.abs(s - Math.round(s)) * ((Math.PI * R) / n)
      const shift = noise3(seed ^ 8, i * 3.7, 0, 0) * 0.16
      d = Math.max(Math.abs(r - R - shift) - p.thick / 2, Math.abs(z) - p.depth / 2 - shift * 0.5) + 0.14 * smoothstep(0.16, 0, g)
      if (i >= n - 2 - missing && i < n - 2) d = Math.max(d, 0.4)
    } else {
      const ax = Math.abs(x) - R
      const course = p.block * 0.8
      const g = Math.abs(y / course - Math.round(y / course)) * course
      const shift = noise3(seed ^ 6, Math.round(y / course - 0.5) * 2.3, x > 0 ? 9 : 0, 0) * 0.14
      d = sdRoundBox(ax - shift, y - spring / 2, z, p.thick / 2, spring / 2 + 0.05, p.depth / 2, 0.12) + 0.13 * smoothstep(0.16, 0, g)
    }
    return d * 0.85 + rough(x, y, z)
  }
  const w = R + p.thick
  return meshField(f, { lo: [-w, -0.3, -p.depth], hi: [w, p.height + p.thick, p.depth], cell: Math.max(w * 2, p.height) / p.cells[tier], seed, surface: p.surface })
}

/** Black-smoker chimneys: gnarled spires with ember cracks near the mouth. */
export function chimney(p: Params<"chimney">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const ember = hexLinear(p.ember)
  const spires = Array.from({ length: p.spires }, (_, i) => {
    const a = i * GOLDEN_ANGLE
    const o = i === 0 ? 0 : p.radius[1] * rng.range(0.9, 1.6)
    const h = rng.pick(p.height) * (i === 0 ? 1 : rng.range(0.4, 0.75))
    return { a: [Math.cos(a) * o, 0, Math.sin(a) * o] as V3, b: [Math.cos(a) * o * 1.25 + rng.range(-0.5, 0.5), h, Math.sin(a) * o * 1.25 + rng.range(-0.5, 0.5)] as V3, r0: rng.pick(p.radius), r1: p.radius[0] * 0.42 }
  })
  const rough = displace(seed, p.octaves)
  const f: Field = (x, y, z) => {
    let d = 1e9
    let hole = 1e9
    for (const s of spires) {
      d = smin(d, sdCapsule(x, y, z, s.a, s.b, s.r0, s.r1), 0.9)
      hole = Math.min(hole, sdCapsule(x, y, z, [s.b[0], s.b[1] - s.r1 * 1.5, s.b[2]], [s.b[0], s.b[1] + 3, s.b[2]], s.r1 * 0.5, s.r1 * 0.75))
    }
    const ledge = 0.22 * Math.abs(Math.sin(y * 1.7 + noise3(seed ^ 2, x / 2, y / 2, z / 2) * 2))
    return smax(d - ledge + rough(x, y, z), -hole, 0.2)
  }
  const w = p.radius[1] * 3.6
  const hTop = p.height[1] + 1.5
  const glow = (q: V3) => {
    let m = 0
    for (const s of spires) m = Math.max(m, smoothstep(s.r1 * 2.6, s.r1 * 0.5, Math.hypot(q[0] - s.b[0], (q[1] - s.b[1]) * 0.6, q[2] - s.b[2])))
    return m * smoothstep(0.3, 0.62, 0.5 + 0.5 * noise3(seed ^ 90, q[0] * 1.6, q[1] * 1.1, q[2] * 1.6))
  }
  const mesh = meshField(f, {
    lo: [-w, -0.5, -w],
    hi: [w, hTop, w],
    cell: Math.max(w * 2, hTop) / p.cells[tier],
    seed,
    surface: p.surface,
    paint: (q, _n, c) => lerp3(c, ember, glow(q)),
  })
  for (let i = 0; i < mesh.position.length / 3; i++) {
    mesh.fx[i * 4 + 2] = glow([mesh.position[i * 3]!, mesh.position[i * 3 + 1]!, mesh.position[i * 3 + 2]!])
  }
  return mesh
}

export function star(p: Params<"star">, seed: number, tier: Tier): MeshData {
  const rng = new Rng(seed)
  const arms = Array.from({ length: p.arms }, (_, i) => {
    const a = (i / p.arms) * TAU + rng.range(-0.12, 0.12)
    const bend = rng.range(-0.25, 0.25)
    const m: V3 = [Math.cos(a) * p.radius * 0.5, 0.1, Math.sin(a) * p.radius * 0.5]
    return { m, e: [Math.cos(a + bend) * p.radius, 0.04, Math.sin(a + bend) * p.radius] as V3 }
  })
  const f: Field = (x, y, z) => {
    let d = 1e9
    for (const a of arms) {
      d = smin(d, sdCapsule(x, y * 1.35, z, [0, 0.12, 0], a.m, p.radius * 0.24, p.radius * 0.17), 0.14)
      d = smin(d, sdCapsule(x, y * 1.35, z, a.m, a.e, p.radius * 0.17, p.radius * 0.06), 0.1)
    }
    return d - 0.03 * Math.abs(noise3(seed, x * 9, y * 9, z * 9))
  }
  const w = p.radius * 1.25
  return meshField(f, { lo: [-w, -0.1, -w], hi: [w, p.radius * 0.6, w], cell: (w * 2) / p.cells[tier], seed, surface: p.surface })
}
