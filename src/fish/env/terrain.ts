/** Seabed height as a pure function of position, shared by the mesh and the scatter. */
import { FLOOR_Y, TANK_HALF_D, TANK_HALF_W } from "@/blocks/fishTankLayout"
import { clamp, fbm3, hashString, noise3, smoothstep } from "@/fish/gen/field"
import { MeshBuilder, type MeshData } from "@/fish/gen/mesh"
import type { GroundSpec } from "./schema"

/** Distance from the middle in tank half-sizes: 1 is the glass, all the way round. */
export function edgeOf(x: number, z: number): number {
  return Math.max(Math.abs(x) / TANK_HALF_W, Math.abs(z) / TANK_HALF_D)
}

/** Rounder outside the glass, so the far seabed does not show box corners. */
function reach(x: number, z: number): number {
  const box = edgeOf(x, z)
  const round = Math.hypot(x / TANK_HALF_W, z / TANK_HALF_D)
  return box + (round - box) * smoothstep(1, 1.6, box)
}

export function heightField(id: string, g: GroundSpec): (x: number, z: number) => number {
  const seed = hashString(id)
  return (x, z) => {
    let h = 0
    g.relief.forEach(([size, amp], i) => {
      h += amp * noise3(seed + i * 131, x / size, 0.5, z / size)
    })
    const e = reach(x, z)
    // Slightly dished: the middle stays low and clear.
    h += 1.1 * smoothstep(0.35, 1, e)
    const w = smoothstep(g.wall.from, g.wall.to, e)
    if (w > 0) h += w * (g.wall.height + g.wall.rough * fbm3(seed ^ 77, x / 19, 2.5, z / 19, 4))
    return FLOOR_Y + Math.max(-0.6, h)
  }
}

interface GridOptions {
  halfW: number
  halfD: number
  cell: number
  skip?: (x: number, z: number) => boolean
  /** Drop a wall of this depth around the outside (the cut sand behind the glass). */
  skirt?: number
}

function grid(f: (x: number, z: number) => number, o: GridOptions): MeshData {
  const b = new MeshBuilder()
  const nx = Math.round((o.halfW * 2) / o.cell)
  const nz = Math.round((o.halfD * 2) / o.cell)
  const e = o.cell * 0.5
  const px = (i: number) => -o.halfW + (i / nx) * o.halfW * 2
  const pz = (j: number) => -o.halfD + (j / nz) * o.halfD * 2
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = px(i)
      const z = pz(j)
      const dx = f(x + e, z) - f(x - e, z)
      const dz = f(x, z + e) - f(x, z - e)
      const l = Math.hypot(dx, 2 * e, dz)
      b.vertex({ p: [x, f(x, z), z], n: [-dx / l, (2 * e) / l, -dz / l], uv: [0, clamp(1 - (2 * e) / l, 0, 1)] })
    }
  }
  const at = (i: number, j: number) => j * (nx + 1) + i
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      if (o.skip?.((px(i) + px(i + 1)) / 2, (pz(j) + pz(j + 1)) / 2)) continue
      b.quad(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j))
    }
  }
  const { skirt } = o
  if (skirt) {
    const side = (points: Array<[number, number]>, n: [number, number, number]) => {
      const start = b.count
      for (const [x, z] of points) {
        b.vertex({ p: [x, f(x, z), z], n, uv: [1, 0] })
        b.vertex({ p: [x, FLOOR_Y - skirt, z], n, uv: [1, 0] })
      }
      for (let k = 0; k < points.length - 1; k++) b.quad(start + k * 2, start + k * 2 + 1, start + k * 2 + 3, start + k * 2 + 2)
    }
    const xs = Array.from({ length: nx + 1 }, (_, i) => px(i))
    const zs = Array.from({ length: nz + 1 }, (_, j) => pz(j))
    side(xs.map((x) => [x, o.halfD]), [0, 0, 1])
    side([...xs].reverse().map((x) => [x, -o.halfD]), [0, 0, -1])
    side([...zs].reverse().map((z) => [o.halfW, z]), [1, 0, 0])
    side(zs.map((z) => [-o.halfW, z]), [-1, 0, 0])
  }
  return b.build()
}

const NEAR_CELL = [2, 1] as const
const FAR_CELL = [6, 4] as const
const FAR_HALF = 128

export interface TerrainMeshes {
  /** Inside the glass. */
  near: MeshData
  /** Everything beyond it, shown only under water. */
  far: MeshData
}

export function buildTerrain(id: string, g: GroundSpec, tier: 0 | 1): TerrainMeshes {
  const f = heightField(id, g)
  return {
    near: grid(f, { halfW: TANK_HALF_W, halfD: TANK_HALF_D, cell: NEAR_CELL[tier], skirt: 3 }),
    // One far cell overlaps the near ground, a little lower, so no gap opens.
    far: grid((x, z) => f(x, z) - 0.35 * smoothstep(1.12, 0.98, edgeOf(x, z)), {
      halfW: FAR_HALF,
      halfD: FAR_HALF,
      cell: FAR_CELL[tier],
      skip: (x, z) => Math.abs(x) < TANK_HALF_W - FAR_CELL[tier] && Math.abs(z) < TANK_HALF_D - FAR_CELL[tier],
    }),
  }
}
