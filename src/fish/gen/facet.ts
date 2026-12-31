/**
 * The low poly look: folds a fine mesh into a few large, flat facets.
 * Quadric edge collapse (Garland and Heckbert) that always keeps one of the
 * two end points, so motion weights and skin coordinates stay exact. Vertices
 * at the same place are treated as one; each corner keeps its own skin side.
 */
import { hashString } from "./field"
import type { MeshData } from "./mesh"

/** Prefers even triangles over slivers where the shape is nearly flat. */
const EVENNESS = 0.012
/** How firmly open edges (fin roots, tube ends) hold their outline. */
const BORDER = 6

/** Brightness of a facet, darkest and lightest: hand-cut paper is never one even tone. */
const TONE = [0.86, 1.1] as const

/** Symmetric 4x4 as 10 numbers per point. */
const Q = 10

function addPlane(q: Float64Array, o: number, a: number, b: number, c: number, d: number, w: number): void {
  const v = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d]
  for (let i = 0; i < Q; i++) q[o + i] = q[o + i]! + v[i]! * w
}

function errorAt(q: Float64Array, o: number, x: number, y: number, z: number): number {
  return (
    q[o]! * x * x + 2 * q[o + 1]! * x * y + 2 * q[o + 2]! * x * z + 2 * q[o + 3]! * x +
    q[o + 4]! * y * y + 2 * q[o + 5]! * y * z + 2 * q[o + 6]! * y +
    q[o + 7]! * z * z + 2 * q[o + 8]! * z + q[o + 9]!
  )
}

interface Collapse {
  cost: number
  /** `from` moves onto `to`. */
  from: number
  to: number
  stamp: number
}

/** Smallest first. */
class Heap {
  private readonly a: Collapse[] = []
  push(c: Collapse): void {
    const { a } = this
    let i = a.push(c) - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p]!.cost <= c.cost) break
      a[i] = a[p]!
      i = p
    }
    a[i] = c
  }
  pop(): Collapse | undefined {
    const { a } = this
    const top = a[0]
    const last = a.pop()
    if (!last || a.length === 0) return top
    let i = 0
    for (;;) {
      let k = i * 2 + 1
      if (k >= a.length) break
      if (k + 1 < a.length && a[k + 1]!.cost < a[k]!.cost) k++
      if (a[k]!.cost >= last.cost) break
      a[i] = a[k]!
      i = k
    }
    a[i] = last
    return top
  }
}

/** At most about `target` flat triangles, unindexed: every facet has its own three corners. */
export function facet(m: MeshData, target: number): MeshData {
  // 1. One point per place.
  const count = m.position.length / 3
  let size = 1e-9
  for (const v of m.position) size = Math.max(size, Math.abs(v))
  const step = size * 1e-4
  const pointOf = new Int32Array(count)
  const members: number[][] = []
  const known = new Map<string, number>()
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(m.position[i * 3]! / step)},${Math.round(m.position[i * 3 + 1]! / step)},${Math.round(m.position[i * 3 + 2]! / step)}`
    let p = known.get(key)
    if (p === undefined) {
      p = members.push([]) - 1
      known.set(key, p)
    }
    pointOf[i] = p
    members[p]!.push(i)
  }
  const at = members.map((list) => [0, 1, 2].map((k) => m.position[list[0]! * 3 + k]!) as [number, number, number])

  // 2. Faces as corner vertices; `P` reads the point of a corner.
  const faces: Array<[number, number, number] | null> = []
  const around = members.map(() => new Set<number>())
  const quad = new Float64Array(members.length * Q)
  const normalOf = (a: number, b: number, c: number): [number, number, number] => {
    const [p, q, r] = [at[a]!, at[b]!, at[c]!]
    const ux = q[0] - p[0]
    const uy = q[1] - p[1]
    const uz = q[2] - p[2]
    const vx = r[0] - p[0]
    const vy = r[1] - p[1]
    const vz = r[2] - p[2]
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
  }
  const edges = new Map<number, number>()
  const edgeKey = (a: number, b: number) => (a < b ? a * members.length + b : b * members.length + a)
  let alive = 0
  let area = 0
  for (let i = 0; i < m.index.length; i += 3) {
    const f: [number, number, number] = [m.index[i]!, m.index[i + 1]!, m.index[i + 2]!]
    const [a, b, c] = f.map((v) => pointOf[v]!) as [number, number, number]
    if (a === b || b === c || a === c) continue
    const n = normalOf(a, b, c)
    const l = Math.hypot(...n)
    if (l < 1e-14) continue
    const id = faces.push(f) - 1
    alive++
    area += l / 2
    const p = at[a]!
    const u = [n[0] / l, n[1] / l, n[2] / l] as const
    for (const v of [a, b, c]) {
      around[v]!.add(id)
      addPlane(quad, v * Q, u[0], u[1], u[2], -(u[0] * p[0] + u[1] * p[1] + u[2] * p[2]), l / 6)
    }
    for (const [s, e] of [[a, b], [b, c], [c, a]] as const) edges.set(edgeKey(s, e), (edges.get(edgeKey(s, e)) ?? 0) + 1)
  }
  for (const f of faces) {
    const [a, b, c] = f!.map((v) => pointOf[v]!) as [number, number, number]
    const n = normalOf(a, b, c)
    for (const [s, e] of [[a, b], [b, c], [c, a]] as const) {
      if (edges.get(edgeKey(s, e)) !== 1) continue
      const [p, q] = [at[s]!, at[e]!]
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as const
      const w = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]] as const
      const l = Math.hypot(...w) || 1
      const len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2
      const [x, y, z] = [w[0] / l, w[1] / l, w[2] / l]
      for (const v of [s, e]) addPlane(quad, v * Q, x, y, z, -(x * p[0] + y * p[1] + z * p[2]), len2 * BORDER)
    }
  }

  // 3. Collapse the cheapest edge until few enough facets are left.
  const stamp = new Int32Array(members.length)
  const heap = new Heap()
  const mean = area / Math.max(1, target)
  const offer = (a: number, b: number) => {
    const [p, q] = [at[a]!, at[b]!]
    const long = ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2) * mean * EVENNESS
    const toB = errorAt(quad, a * Q, ...q) + errorAt(quad, b * Q, ...q)
    const toA = errorAt(quad, a * Q, ...p) + errorAt(quad, b * Q, ...p)
    const move = toB <= toA ? { from: a, to: b } : { from: b, to: a }
    heap.push({ ...move, cost: Math.min(toA, toB) + long, stamp: stamp[a]! + stamp[b]! })
  }
  const neighbours = (p: number) => {
    const out = new Set<number>()
    for (const f of around[p]!) for (const v of faces[f]!) if (pointOf[v] !== p) out.add(pointOf[v]!)
    return out
  }
  for (const key of edges.keys()) offer(Math.floor(key / members.length), key % members.length)
  while (alive > target) {
    const c = heap.pop()
    if (!c) break
    const { from, to } = c
    if (!around[from]!.size || !around[to]!.size || c.stamp !== stamp[from]! + stamp[to]!) continue
    // Two shared neighbours at most, or the skin would fold onto itself.
    const ring = neighbours(from)
    let shared = 0
    for (const n of neighbours(to)) if (ring.has(n)) shared++
    if (shared > 2) continue
    let flips = false
    for (const id of around[from]!) {
      const pts = faces[id]!.map((v) => pointOf[v]!) as [number, number, number]
      if (pts.includes(to)) continue
      const n0 = normalOf(...pts)
      const n1 = normalOf(...(pts.map((p) => (p === from ? to : p)) as [number, number, number]))
      const l = Math.hypot(...n0) * Math.hypot(...n1)
      if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < l * 0.25) {
        flips = true
        break
      }
    }
    if (flips) continue
    for (const id of [...around[from]!]) {
      const f = faces[id]!
      if (f.some((v) => pointOf[v] === to)) {
        for (const v of f) around[pointOf[v]!]!.delete(id)
        faces[id] = null
        alive--
        continue
      }
      const k = f.findIndex((v) => pointOf[v] === from)
      f[k] = twin(m, f[k]!, members[to]!)
      around[to]!.add(id)
    }
    around[from]!.clear()
    for (let i = 0; i < Q; i++) quad[to * Q + i] = quad[to * Q + i]! + quad[from * Q + i]!
    stamp[to] = stamp[to]! + 1
    for (const n of neighbours(to)) offer(to, n)
  }
  return flat(m, faces.filter((f) => f !== null))
}

/** The vertex at the new place that lies on the same side of the skin. */
function twin(m: MeshData, corner: number, choices: readonly number[]): number {
  let best = choices[0]!
  let near = Infinity
  for (const v of choices) {
    const d = (m.uv[v * 2]! - m.uv[corner * 2]!) ** 2 + (m.uv[v * 2 + 1]! - m.uv[corner * 2 + 1]!) ** 2
    if (d < near) {
      near = d
      best = v
    }
  }
  return best
}

/** Own corners, one normal, one colour and one shade per facet. */
function flat(m: MeshData, faces: ReadonlyArray<readonly [number, number, number]>): MeshData {
  const n = faces.length * 3
  const out: MeshData = {
    position: new Float32Array(n * 3),
    normal: new Float32Array(n * 3),
    color: new Float32Array(n * 3),
    fx: new Float32Array(n * 4),
    uv: new Float32Array(n * 2),
    move: new Float32Array(m.move.length ? n * 4 : 0),
    index: Uint32Array.from({ length: n }, (_, i) => i),
  }
  const mean = (a: Float32Array, f: readonly number[], width: number, k: number) => (a[f[0]! * width + k]! + a[f[1]! * width + k]! + a[f[2]! * width + k]!) / 3
  faces.forEach((f, id) => {
    const p = f.map((v) => [0, 1, 2].map((k) => m.position[v * 3 + k]!)) as number[][]
    const u = [0, 1, 2].map((k) => p[1]![k]! - p[0]![k]!)
    const v = [0, 1, 2].map((k) => p[2]![k]! - p[0]![k]!)
    const w = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]
    const l = Math.hypot(...w)
    const normal = l > 1e-14 ? w.map((x) => x / l) : [0, 1, 0]
    const tone = TONE[0] + (TONE[1] - TONE[0]) * (hashString(`facet${id}`) / 2 ** 32)
    const color = [0, 1, 2].map((k) => mean(m.color, f, 3, k) * tone)
    const fx = [0, 1, 2, 3].map((k) => mean(m.fx, f, 4, k))
    f.forEach((from, c) => {
      const to = id * 3 + c
      out.position.set(p[c]!, to * 3)
      out.normal.set(normal, to * 3)
      out.color.set(color, to * 3)
      out.fx.set(fx, to * 4)
      out.uv.set(m.uv.subarray(from * 2, from * 2 + 2), to * 2)
      if (m.move.length) out.move.set(m.move.subarray(from * 4, from * 4 + 4), to * 4)
    })
  })
  return out
}
