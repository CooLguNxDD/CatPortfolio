/** Things that glow at night: their lit parts are white, the lamp's colour comes with each copy. */
import { Rng, clamp, hexLinear, lerp3, noise3, sdEllipsoid, sdRoundBox, smax, smin, smoothstep, type V3 } from "../field"
import type { MeshData } from "../mesh"
import type { Field } from "../nets"
import type { Params } from "../schemas"
import { meshField } from "../surface"
import { displace, type Tier } from "./solids"

const WHITE: V3 = [1, 1, 1]

/** Mesh a field whose points also know how much they glow. */
function glowing(f: Field, glow: Field, o: Parameters<typeof meshField>[1]): MeshData {
  const { paint } = o
  const mesh = meshField(f, { ...o, paint: (p, n, c, h) => lerp3(paint ? paint(p, n, c, h) : c, WHITE, glow(...p)) })
  for (let i = 0; i < mesh.position.length / 3; i++) {
    const g = glow(mesh.position[i * 3]!, mesh.position[i * 3 + 1]!, mesh.position[i * 3 + 2]!)
    mesh.fx[i * 4 + 2] = g
    mesh.fx[i * 4] = Math.max(mesh.fx[i * 4]!, g)
  }
  return mesh
}

/** Garden lantern of stone: foot, post, a light box with four windows, a flared roof. */
export function lantern(p: Params<"lantern">, seed: number, tier: Tier): MeshData {
  const h = p.height
  const w = p.width
  const rough = displace(seed, p.octaves)
  const box = { y: h * 0.645, half: h * 0.095, wide: w * 0.56 }
  const core: Field = (x, y, z) => sdRoundBox(x, y - box.y, z, box.wide * 0.8, box.half * 0.95, box.wide * 0.8, 0.06)
  const stone: Field = (x, y, z) => {
    const r = Math.hypot(x, z)
    let d = sdRoundBox(x, y - h * 0.03, z, w * 0.8, h * 0.05, w * 0.8, 0.1)
    d = Math.min(d, sdRoundBox(x, y - h * 0.1, z, w * 0.58, h * 0.03, w * 0.58, 0.08))
    // The post is thinnest in the middle and carries a cup-shaped table.
    const waist = Math.abs(y / h - 0.3) / 0.2
    d = smin(d, Math.max(r - w * (0.24 + 0.07 * waist * waist), Math.abs(y - h * 0.3) - h * 0.2), 0.12)
    const cup = clamp((y - h * 0.47) / (h * 0.07), 0, 1)
    d = smin(d, Math.max(Math.max(Math.abs(x), Math.abs(z)) - w * (0.32 + 0.44 * cup), Math.abs(y - h * 0.51) - h * 0.04) * 0.75, 0.06)
    // Light box: four posts stay when the windows are cut out.
    const shell = sdRoundBox(x, y - box.y, z, box.wide, box.half, box.wide, 0.05)
    const open = box.wide * 0.66
    const window = Math.max(Math.min(Math.abs(x), Math.abs(z)) - open, Math.abs(y - box.y) - box.half * 0.8)
    d = Math.min(d, smax(shell, -window, 0.05))
    // Roof: steep at the top, turned up at the corners.
    const t = clamp((y - h * 0.74) / (h * 0.17), 0, 1)
    const far = Math.max(Math.abs(x), Math.abs(z))
    const corner = Math.min(Math.abs(x), Math.abs(z)) / w
    const eave = y - h * 0.1 * corner * corner * (1 - t)
    d = Math.min(d, smax(far - w * (1 - t) ** 1.7 - w * 0.13, Math.abs(eave - h * 0.83) - h * 0.09, 0.06) * 0.6)
    // A solid rim under the eaves.
    d = Math.min(d, sdRoundBox(x, eave - h * 0.755, z, w * 1.08, h * 0.03, w * 1.08, 0.08) * 0.8)
    return Math.min(d, sdEllipsoid(x, y - h * 0.945, z, w * 0.17, h * 0.055, w * 0.17))
  }
  const f: Field = (x, y, z) => Math.min(stone(x, y, z) + rough(x, y, z), core(x, y, z))
  const r = w * 1.25
  const glow: Field = (x, y, z) => smoothstep(0.02, -0.03, core(x, y, z) - stone(x, y, z))
  return glowing(f, glow, { lo: [-r, -0.3, -r], hi: [r, h * 1.03, r], cell: h / p.cells[tier], seed, surface: p.surface })
}

/** Giant clam, open, with a glowing pearl on its mantle. The hinge is at the back (-z). */
export function clam(p: Params<"clam">, seed: number, tier: Tier): MeshData {
  const R = p.radius
  const rng = new Rng(seed)
  const open = p.open * rng.range(0.9, 1.1)
  const c = Math.cos(open)
  const s = Math.sin(open)
  const hinge: V3 = [0, R * 0.55, -R * 0.8]
  const nacre = hexLinear(p.nacre)
  const mantle = hexLinear(p.mantle)
  const pearlAt: V3 = [0, hinge[1] + R * p.pearl * 0.75, R * 0.14]
  /** One valve in hinge space: below y = 0, zigzag lip, ribs fanning out from the hinge. */
  const bowl = (x: number, y: number, z: number) => {
    const rib = Math.cos(Math.atan2(x, z + R * 0.3) * p.ribs)
    const reach = smoothstep(0.1, 1.5, z / R)
    return { skin: sdEllipsoid(x, y, z - R * 0.8, R, R * 0.58, R * 0.82) - R * 0.1 * rib * reach, lip: R * 0.17 * rib * reach }
  }
  const parts = (x: number, y: number, z: number): { shell: number; inner: number; soft: number; pearl: number } => {
    const hy = y - hinge[1]
    const hz = z - hinge[2]
    const lower = bowl(x, hy, hz)
    // Turn the point back by the opening angle, then the upper valve is the lower one upside down.
    const uy = -(hy * c - hz * s)
    const uz = hy * s + hz * c
    const upper = bowl(x, uy, uz)
    const thick = R * 0.07
    const a = smax(Math.abs(lower.skin + thick) - thick, hy - lower.lip, 0.04)
    const b = smax(Math.abs(upper.skin + thick) - thick, uy + upper.lip, 0.04)
    return {
      shell: Math.min(a, b) * 0.8,
      inner: Math.min(lower.skin, upper.skin) + thick * 1.1,
      soft: smax(lower.skin + thick, hy + R * 0.06 - R * 0.05 * noise3(seed, x * 2.6, 0, z * 2.6), 0.1) * 0.8,
      pearl: Math.hypot(x - pearlAt[0], y - pearlAt[1], z - pearlAt[2]) - R * p.pearl,
    }
  }
  const f: Field = (x, y, z) => {
    const q = parts(x, y, z)
    return Math.min(q.shell, q.soft, q.pearl)
  }
  const glow: Field = (x, y, z) => {
    const q = parts(x, y, z)
    // The pearl itself, and a breath of it on what it lies on.
    return Math.max(smoothstep(0.03, -0.02, q.pearl - Math.min(q.shell, q.soft)), 0.1 * smoothstep(R * 0.45, 0, q.pearl))
  }
  return glowing(f, glow, {
    lo: [-R * 1.15, -R * 0.15, -R * 1.15],
    hi: [R * 1.15, R * 2.3, R * 1.15],
    cell: (R * 2.3) / p.cells[tier],
    seed,
    surface: p.surface,
    paint: ([x, y, z], _n, col) => {
      const q = parts(x, y, z)
      const inside = lerp3(col, nacre, smoothstep(0.02, -0.06, q.inner))
      const spots = 0.65 + 0.7 * smoothstep(0.1, 0.5, noise3(seed ^ 11, x * 5, y * 5, z * 5))
      return lerp3(inside, [mantle[0] * spots, mantle[1] * spots, mantle[2] * spots], smoothstep(0.03, -0.03, q.soft - q.shell))
    },
  })
}
