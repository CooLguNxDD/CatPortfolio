/**
 * What every generator returns: plain typed arrays, ready to transfer from the
 * worker and to wrap in a three.js BufferGeometry.
 */
import { facet } from "./facet"
import type { V3 } from "./field"

export interface MeshData {
  position: Float32Array
  normal: Float32Array
  /** Linear RGB. */
  color: Float32Array
  /** Per-vertex effects: [occlusion 0..1, sway in units, glow 0..1, thinness 0..1]. */
  fx: Float32Array
  uv: Float32Array
  /**
   * Creature motion weights: [spine 0 nose .. 1 tail base (more on the tail
   * fin), wing stroke, fin flutter, bell pulse]. Empty for scenery.
   */
  move: Float32Array
  index: Uint32Array
}

export interface VertexInput {
  p: V3
  n?: V3
  c?: V3
  ao?: number
  sway?: number
  glow?: number
  thin?: number
  uv?: [number, number]
  move?: [number, number, number, number]
}

const WHITE: V3 = [1, 1, 1]
const UP: V3 = [0, 1, 0]

/** Growable mesh; `merge` joins parts, `smoothNormals` recomputes them from faces. */
export class MeshBuilder {
  private pos: number[] = []
  private nrm: number[] = []
  private col: number[] = []
  private fxs: number[] = []
  private uvs: number[] = []
  private mov: number[] = []
  readonly idx: number[] = []

  get count(): number {
    return this.pos.length / 3
  }

  vertex(v: VertexInput): number {
    const n = v.n ?? UP
    const c = v.c ?? WHITE
    this.pos.push(v.p[0], v.p[1], v.p[2])
    this.nrm.push(n[0], n[1], n[2])
    this.col.push(c[0], c[1], c[2])
    this.fxs.push(v.ao ?? 1, v.sway ?? 0, v.glow ?? 0, v.thin ?? 0)
    this.uvs.push(v.uv?.[0] ?? 0, v.uv?.[1] ?? 0)
    const m = v.move
    this.mov.push(m?.[0] ?? 0, m?.[1] ?? 0, m?.[2] ?? 0, m?.[3] ?? 0)
    return this.count - 1
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c)
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d)
  }

  /** Join a (rows × cols) block of vertices starting at `start` into quads. */
  grid(start: number, rows: number, cols: number, flip = false): void {
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = start + r * cols + c
        const b = a + 1
        const d = a + cols
        const e = d + 1
        if (flip) this.quad(a, d, e, b)
        else this.quad(a, b, e, d)
      }
    }
  }

  /** Area-weighted normals for vertices from `from` on, using triangles from `fromIndex` on. */
  smoothNormals(from = 0, fromIndex = 0): void {
    const { pos, nrm, idx } = this
    for (let i = from * 3; i < nrm.length; i++) nrm[i] = 0
    for (let i = fromIndex; i < idx.length; i += 3) {
      const a = idx[i]! * 3
      const b = idx[i + 1]! * 3
      const c = idx[i + 2]! * 3
      const ux = pos[b]! - pos[a]!
      const uy = pos[b + 1]! - pos[a + 1]!
      const uz = pos[b + 2]! - pos[a + 2]!
      const vx = pos[c]! - pos[a]!
      const vy = pos[c + 1]! - pos[a + 1]!
      const vz = pos[c + 2]! - pos[a + 2]!
      const nx = uy * vz - uz * vy
      const ny = uz * vx - ux * vz
      const nz = ux * vy - uy * vx
      for (const k of [a, b, c]) {
        nrm[k] = nrm[k]! + nx
        nrm[k + 1] = nrm[k + 1]! + ny
        nrm[k + 2] = nrm[k + 2]! + nz
      }
    }
    for (let i = from * 3; i < nrm.length; i += 3) {
      const l = Math.hypot(nrm[i]!, nrm[i + 1]!, nrm[i + 2]!)
      // No face with any area here (the far side of a pole): point it up.
      if (l === 0) {
        nrm[i + 1] = 1
        continue
      }
      nrm[i] = nrm[i]! / l
      nrm[i + 1] = nrm[i + 1]! / l
      nrm[i + 2] = nrm[i + 2]! / l
    }
  }

  /** Fold everything added so far into about `target` flat facets. */
  facet(target: number): void {
    const m = facet(this.build(), target)
    for (const list of [this.pos, this.nrm, this.col, this.fxs, this.uvs, this.mov, this.idx]) list.length = 0
    this.append(m)
  }

  append(m: MeshData): void {
    const start = this.count
    for (const [list, data] of [[this.pos, m.position], [this.nrm, m.normal], [this.col, m.color], [this.fxs, m.fx], [this.uvs, m.uv], [this.mov, m.move]] as const) {
      for (const v of data) list.push(v)
    }
    for (const i of m.index) this.idx.push(start + i)
  }

  build(): MeshData {
    return {
      position: Float32Array.from(this.pos),
      normal: Float32Array.from(this.nrm),
      color: Float32Array.from(this.col),
      fx: Float32Array.from(this.fxs),
      uv: Float32Array.from(this.uvs),
      move: Float32Array.from(this.mov),
      index: Uint32Array.from(this.idx),
    }
  }
}

/** Buffers to hand over (not copy) when a mesh crosses the worker boundary. */
export function meshBuffers(m: MeshData): ArrayBuffer[] {
  return [m.position, m.normal, m.color, m.fx, m.uv, m.move, m.index].map((a) => a.buffer as ArrayBuffer)
}
export function triangleCount(m: MeshData): number {
  return m.index.length / 3
}
