/** Pure placement math for the project scenes. No DOM, no randomness. */

export interface Point {
  x: number
  y: number
}

const DEG = Math.PI / 180

/**
 * Dots on arcs that open to the right of a hub, inner arc first, so any count
 * reads as a fan. `reach` caps how far a dot may sit above or below the hub.
 */
export function fan(
  count: number,
  hub: Point,
  opts = { first: 84, step: 29, gap: 21, spread: 66, reach: 132 },
): Point[] {
  const out: Point[] = []
  for (let r = opts.first; out.length < count; r += opts.step) {
    const half = Math.min(opts.spread * DEG, Math.asin(Math.min(1, opts.reach / r)))
    const fits = Math.max(1, Math.floor((2 * half * r) / opts.gap) + 1)
    const n = Math.min(fits, count - out.length)
    const step = n > 1 ? (2 * half) / Math.max(1, fits - 1) : 0
    const start = (-step * (n - 1)) / 2
    for (let i = 0; i < n; i++) {
      const a = start + i * step
      out.push({ x: hub.x + r * Math.cos(a), y: hub.y + r * Math.sin(a) })
    }
  }
  return out
}

/** `n` evenly spaced values from `from` to `to`; the middle when n is 1. */
export function spread(n: number, from: number, to: number): number[] {
  if (n <= 1) return [(from + to) / 2]
  return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1))
}

/** Deterministic scatter (golden-angle spiral squashed into a box). */
export function scatter(n: number, centre: Point, rx: number, ry: number): Point[] {
  const golden = 137.508 * DEG
  return Array.from({ length: n }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / n)
    return { x: centre.x + rx * r * Math.cos(i * golden), y: centre.y + ry * r * Math.sin(i * golden) }
  })
}

/** Horizontal S-curve between two points. */
export function link(a: Point, b: Point): string {
  const mid = (a.x + b.x) / 2
  return `M${a.x} ${a.y} C${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}`
}

/** Pods running under a load curve, one entry per time slot. */
export function podLoad(slots: number, max: number): number[] {
  return Array.from({ length: slots }, (_, i) => {
    const t = i / (slots - 1)
    const wave = Math.sin(t * Math.PI) * 0.75 + Math.sin(t * Math.PI * 3) * 0.25
    return Math.max(1, Math.round(1 + wave * (max - 1)))
  })
}
