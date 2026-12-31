/**
 * How background schools move: every group follows its own looping path and
 * each fish keeps a loose, breathing place in it. Pure math, no three.
 */
import { WATER_Y } from "@/blocks/fishTankLayout"
import type { SchoolSpec } from "@/fish/env/schema"
import { Rng, TAU, clamp } from "@/fish/gen/field"

export interface SchoolFish {
  group: number
  /** Place in the group, in units. */
  ox: number
  oy: number
  oz: number
  /** Time shift along the path, seconds. */
  lag: number
  seed: number
  scale: number
  /** Steer-away offset, eased. */
  px: number
  py: number
  pz: number
}

export interface SchoolGroup {
  phase: number
  y: number
  dir: number
  /** Path shape. */
  k: number
  rx: number
  rz: number
}

export interface School {
  spec: SchoolSpec
  groups: SchoolGroup[]
  fish: SchoolFish[]
}

export interface Pose {
  x: number
  y: number
  z: number
}

export function createSchool(spec: SchoolSpec, count: number, seed: number): School {
  const rng = new Rng(seed)
  const groups = Array.from({ length: spec.groups }, (_, i): SchoolGroup => ({
    phase: (i / spec.groups) * TAU + rng.range(-0.4, 0.4),
    y: spec.y[0] + ((i + rng.range(0.2, 0.8)) / spec.groups) * (spec.y[1] - spec.y[0]),
    dir: i % 2 ? -1 : 1,
    k: rng.range(0.25, 0.5),
    rx: spec.path[0] * rng.range(0.8, 1.1),
    rz: spec.path[1] * rng.range(0.8, 1.1),
  }))
  const fish = Array.from({ length: count }, (_, i): SchoolFish => {
    // A flattened ball, denser in the middle.
    const r = spec.spread * Math.cbrt(rng.unit())
    const [a, b, c] = rng.dir()
    return { group: i % spec.groups, ox: a * r, oy: b * r * 0.55, oz: c * r, lag: rng.range(-0.6, 0.6), seed: rng.unit(), scale: rng.range(spec.scale[0], spec.scale[1]), px: 0, py: 0, pz: 0 }
  })
  return { spec, groups, fish }
}

/** Centre of a group at time t. */
export function groupAt(g: SchoolGroup, speed: number, t: number, out: Pose): Pose {
  const a = g.phase + g.dir * t * speed * 0.16
  out.x = Math.sin(a) * g.rx + Math.sin(a * 2 + g.phase) * g.rx * g.k * 0.4
  out.z = Math.cos(a) * g.rz + Math.sin(a * 3 + g.phase) * g.rz * g.k * 0.3
  out.y = g.y + Math.sin(a * 1.7 + g.phase * 2) * 1.8
  return out
}

/** Resting place of one fish at time t (without avoidance). */
export function fishAt(s: School, f: SchoolFish, t: number, out: Pose): Pose {
  groupAt(s.groups[f.group]!, s.spec.speed, t + f.lag, out)
  const w = t * (0.35 + 0.3 * s.spec.speed)
  const turn = Math.sin(t * 0.07 + f.group * 2) * 0.9
  const c = Math.cos(turn)
  const q = Math.sin(turn)
  out.x += f.ox * c - f.oz * q + Math.sin(w + f.seed * 40) * 0.45
  out.z += f.oz * c + f.ox * q + Math.cos(w * 0.9 + f.seed * 70) * 0.45
  out.y = clamp(out.y + f.oy + Math.sin(w * 0.8 + f.seed * 90) * 0.35, -28, WATER_Y - 1.5)
  return out
}
