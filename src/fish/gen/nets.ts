/**
 * Naive surface nets: a signed-distance field on a lattice becomes one vertex
 * per crossed cell (the mean of its edge crossings) and one quad per crossed
 * lattice edge, wound counter-clockwise seen from outside.
 */
import type { V3 } from "./field"

export type Field = (x: number, y: number, z: number) => number

export interface NetsResult {
  position: number[]
  index: number[]
}

/** Lattice budget: a bake above this would stall the worker for seconds. */
export const MAX_SAMPLES = 1_400_000
/** Lattice points per skip block edge: far blocks are filled from one sample. */
const BLOCK = 4

export function surfaceNets(f: Field, lo: V3, hi: V3, cell: number): NetsResult {
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1
  const ny = Math.ceil((hi[1] - lo[1]) / cell) + 1
  const nz = Math.ceil((hi[2] - lo[2]) / cell) + 1
  const total = nx * ny * nz
  if (total > MAX_SAMPLES) throw new Error(`surface nets: ${total} samples is over ${MAX_SAMPLES} (cell ${cell} too fine)`)

  const s = new Float32Array(total)
  // The fields are close to true distances, so a block whose centre is much
  // farther from the surface than its own half-diagonal cannot be crossed.
  const reach = (BLOCK - 1) * 0.5 * cell * Math.sqrt(3) * 1.6 + cell
  for (let bk = 0; bk < nz; bk += BLOCK) {
    for (let bj = 0; bj < ny; bj += BLOCK) {
      for (let bi = 0; bi < nx; bi += BLOCK) {
        const half = (BLOCK - 1) * 0.5
        const mid = f(lo[0] + (bi + half) * cell, lo[1] + (bj + half) * cell, lo[2] + (bk + half) * cell)
        const far = Math.abs(mid) > reach
        for (let k = bk; k < Math.min(nz, bk + BLOCK); k++) {
          for (let j = bj; j < Math.min(ny, bj + BLOCK); j++) {
            for (let i = bi; i < Math.min(nx, bi + BLOCK); i++) {
              const border = i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1
              const d = far ? mid : f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell)
              // A positive border keeps the mesh closed whatever the field does.
              s[(k * ny + j) * nx + i] = border ? Math.max(d, cell * 0.01) : d
            }
          }
        }
      }
    }
  }

  const cx = nx - 1
  const cy = ny - 1
  const cz = nz - 1
  const vid = new Int32Array(cx * cy * cz).fill(-1)
  const position: number[] = []
  const index: number[] = []
  const corner = new Float32Array(8)
  for (let k = 0; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      for (let i = 0; i < cx; i++) {
        let mask = 0
        for (let c = 0; c < 8; c++) {
          const v = s[((k + ((c >> 2) & 1)) * ny + j + ((c >> 1) & 1)) * nx + i + (c & 1)]!
          corner[c] = v
          if (v < 0) mask |= 1 << c
        }
        if (mask === 0 || mask === 255) continue
        let x = 0
        let y = 0
        let z = 0
        let n = 0
        for (let e = 0; e < EDGES.length; e += 2) {
          const a = EDGES[e]!
          const b = EDGES[e + 1]!
          const va = corner[a]!
          const vb = corner[b]!
          if (va < 0 === vb < 0) continue
          const t = va / (va - vb)
          x += (a & 1) + ((b & 1) - (a & 1)) * t
          y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t
          z += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t
          n++
        }
        vid[(k * cy + j) * cx + i] = position.length / 3
        position.push(lo[0] + (i + x / n) * cell, lo[1] + (j + y / n) * cell, lo[2] + (k + z / n) * cell)
      }
    }
  }

  const n = [nx, ny, nz]
  const p = [0, 0, 0]
  const cellId = (i: number, j: number, k: number) => vid[(k * cy + j) * cx + i]!
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3
    const v = (axis + 2) % 3
    for (p[2] = 0; p[2] < nz; p[2]++) {
      for (p[1] = 0; p[1] < ny; p[1]++) {
        for (p[0] = 0; p[0] < nx; p[0]++) {
          if (p[axis]! + 1 >= n[axis]! || p[u] === 0 || p[v] === 0 || p[u]! >= n[u]! - 1 || p[v]! >= n[v]! - 1) continue
          const at = (p[2]! * ny + p[1]!) * nx + p[0]!
          const step = axis === 0 ? 1 : axis === 1 ? nx : nx * ny
          const s0 = s[at]!
          const s1 = s[at + step]!
          if (s0 < 0 === s1 < 0) continue
          const du = [0, 0, 0]
          const dv = [0, 0, 0]
          du[u] = 1
          dv[v] = 1
          const a = cellId(p[0]! - du[0]! - dv[0]!, p[1]! - du[1]! - dv[1]!, p[2]! - du[2]! - dv[2]!)
          const b = cellId(p[0]! - dv[0]!, p[1]! - dv[1]!, p[2]! - dv[2]!)
          const c = cellId(p[0]!, p[1]!, p[2]!)
          const d = cellId(p[0]! - du[0]!, p[1]! - du[1]!, p[2]! - du[2]!)
          if (s0 < 0) index.push(a, b, c, a, c, d)
          else index.push(a, d, c, a, c, b)
        }
      }
    }
  }
  return { position, index }
}

/** Lattice-cell corner pairs (bit 0 = x, bit 1 = y, bit 2 = z). */
const EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7]
