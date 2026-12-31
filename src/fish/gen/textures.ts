/** Small tileable textures, computed instead of downloaded. */
import { Rng, TAU, clamp } from "./field"

export interface TextureData {
  size: number
  channels: 1 | 4
  data: Uint8Array
}

/**
 * Light through a wavy surface: photons on a grid are bent by a periodic wave
 * field and collected on the floor. Tiles seamlessly.
 */
export function causticTexture(size: number, seed: number): TextureData {
  const rng = new Rng(seed)
  const waves = Array.from({ length: 11 }, () => {
    const ang = rng.range(0, TAU)
    const k = rng.range(1.5, 6.5)
    const kx = Math.round(Math.cos(ang) * k)
    const ky = Math.round(Math.sin(ang) * k)
    const m = Math.max(1, Math.hypot(kx, ky))
    return { kx: kx * TAU, ky: ky * TAU, a: 1 / (m ** 1.35 * TAU), ph: rng.range(0, TAU) }
  })
  const n = Math.round(size * 2.5)
  const sum = new Float32Array(size * size)
  const bend = 0.04
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / n
      const y = (j + 0.5) / n
      let gx = 0
      let gy = 0
      for (const w of waves) {
        const c = Math.cos(w.kx * x + w.ky * y + w.ph) * w.a
        gx += c * w.kx
        gy += c * w.ky
      }
      const px = (((x + gx * bend) % 1) + 1) % 1 * size - 0.5
      const py = (((y + gy * bend) % 1) + 1) % 1 * size - 0.5
      const x0 = Math.floor(px)
      const y0 = Math.floor(py)
      const fx = px - x0
      const fy = py - y0
      const xa = (x0 + size) % size
      const xb = (x0 + 1) % size
      const ya = ((y0 + size) % size) * size
      const yb = ((y0 + 1) % size) * size
      sum[ya + xa]! += (1 - fx) * (1 - fy)
      sum[ya + xb]! += fx * (1 - fy)
      sum[yb + xa]! += (1 - fx) * fy
      sum[yb + xb]! += fx * fy
    }
  }
  const mean = (n * n) / (size * size)
  const data = new Uint8Array(size * size)
  // Mean light 1 is stored at 1/5 (the shader multiplies by 5).
  for (let i = 0; i < data.length; i++) data[i] = clamp(sum[i]! / mean / 5, 0, 1) * 255
  return { size, channels: 1, data }
}

/** Periodic value noise on a `period` lattice. */
function tileNoise(seed: number, period: number): (x: number, y: number) => number {
  const rng = new Rng(seed)
  const g = Float32Array.from({ length: period * period }, () => rng.unit())
  const at = (x: number, y: number) => g[(((y % period) + period) % period) * period + (((x % period) + period) % period)]!
  return (x, y) => {
    const px = x * period
    const py = y * period
    const x0 = Math.floor(px)
    const y0 = Math.floor(py)
    const u = px - x0
    const v = py - y0
    const su = u * u * (3 - 2 * u)
    const sv = v * v * (3 - 2 * v)
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * su
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * su
    return a + (b - a) * sv
  }
}

function toNormal(size: number, height: (x: number, y: number) => number, strength: number): TextureData {
  const h = new Float32Array(size * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = height((x + 0.5) / size, (y + 0.5) / size)
  const data = new Uint8Array(size * size * 4)
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]!
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength
      const l = Math.hypot(dx, dy, 1)
      const o = (y * size + x) * 4
      data[o] = ((dx / l) * 0.5 + 0.5) * 255
      data[o + 1] = ((dy / l) * 0.5 + 0.5) * 255
      data[o + 2] = ((1 / l) * 0.5 + 0.5) * 255
      data[o + 3] = clamp(at(x, y), 0, 1) * 255
    }
  }
  return { size, channels: 4, data }
}

/** Grainy bumps for rock, coral and sand: normal in RGB, height in A. */
export function grainTexture(size: number, seed: number): TextureData {
  const layers = [8, 16, 32, 64].map((p, i) => ({ n: tileNoise(seed + i * 71, p), a: [0.34, 0.28, 0.22, 0.16][i]! }))
  return toNormal(size, (x, y) => layers.reduce((s, l) => s + l.n(x, y) * l.a, 0), size / 40)
}

/** Overlapping fish scales: normal in RGB, height in A. */
export function scaleTexture(size: number): TextureData {
  const rows = 8
  const height = (x: number, y: number) => {
    let best = 0
    for (let k = -1; k <= 2; k++) {
      const row = Math.floor(x * rows) - k
      const cx = (row + 0.5) / rows
      const off = (((row % 2) + 2) % 2) * 0.5
      const cy = (Math.round(y * rows * 0.5 - off) + off) / (rows * 0.5)
      const dx = (x - cx) * rows
      const dy = (y - cy) * rows * 0.5
      const d = Math.hypot(dx * 0.72, dy * 1.5)
      // Rows nearer the head lie on top.
      if (d < 0.95) best = Math.max(best, 0.35 + 0.16 * (2 + k) - d * d * 0.32 - dx * 0.1)
    }
    return best
  }
  return toNormal(size, height, size / 26)
}
