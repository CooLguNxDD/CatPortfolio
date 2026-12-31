/** Where each fish floats in the opening picture. Pure; percentages of the water box. */

import type { FishSpecimenInput } from "@/blocks/fishTankLayout"

export interface SchoolSpot {
  slug: string
  /** Centre, 0..100. */
  x: number
  y: number
  /** 0..1, from the fish's own `size`. */
  size: number
  /** Swims to the right. */
  flip: boolean
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}

/** Step that visits every column once while keeping neighbours in depth far apart. */
function stride(n: number): number {
  let s = Math.max(1, Math.round(n * 0.38))
  while (gcd(s, n) !== 1) s++
  return s
}

/** One column per fish (no overlap), rows by depth rank: shallow first. */
export function schoolSpots(fish: FishSpecimenInput[]): SchoolSpot[] {
  const n = fish.length
  if (!n) return []
  const step = stride(n)
  return [...fish]
    .sort((a, b) => a.depth - b.depth)
    .map((f, rank) => ({
      slug: f.slug,
      x: (((rank * step) % n) + 0.5) * (100 / n),
      y: n === 1 ? 50 : 20 + (rank * 60) / (n - 1),
      size: f.size,
      flip: rank % 2 === 1,
    }))
}
