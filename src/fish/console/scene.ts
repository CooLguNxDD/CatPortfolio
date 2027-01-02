/**
 * The aquarium as text: what the console's window shows. Pure; the component
 * only paints the cells. Pictures come from the environment's `hud` row.
 */
import type { HudSpec } from "../env/schema"

export type Tone = "sky" | "cat" | "crest" | "water" | "plant" | "bloom" | "fish" | "food" | "floor"

export interface Cell {
  x: number
  y: number
  ch: string
  tone: Tone
}

export interface Pellet {
  /** Column, 0..1 of the width. */
  at: number
  /** Second it was dropped. */
  born: number
}

export interface SceneInput {
  spec: HudSpec
  cols: number
  rows: number
  /** Seconds. */
  t: number
  night: boolean
  food: readonly Pellet[]
}

/** Rows above the water: sky and the cat. */
export const AIR_ROWS = 3
/** Rows a pellet sinks per second, and how long the cat stays pleased. */
const SINK = 2.2
const PLEASED = 2.5
const PLANT_GAP = 7
const WAVE = "~~-~≈~-~"
const BUBBLES = ".o°"
const TURNED: Readonly<Record<string, string>> = { ">": "<", "<": ">", "(": ")", ")": "(", "{": "}", "}": "{", "/": "\\", "\\": "/" }
const EYES = { open: "o.o", shut: "-.-", pleased: "^.^" } as const

/** 0..1, always the same for the same numbers. */
function chance(a: number, b: number): number {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return v - Math.floor(v)
}

/** The same swimmer facing left. */
export function turned(text: string): string {
  return [...text].reverse().map((c) => TURNED[c] ?? c).join("")
}

export function consoleScene({ spec, cols, rows, t, night, food }: SceneInput): Cell[] {
  const cells: Cell[] = []
  const put = (text: string, x: number, y: number, tone: Tone) => {
    ;[...text].forEach((ch, i) => {
      const at = Math.round(x) + i
      if (ch !== " " && at >= 0 && at < cols && y >= 0 && y < rows) cells.push({ x: at, y, ch, tone })
    })
  }
  const bed = rows - 1

  // Sky and cat.
  put(night ? "☾" : "☼", 3, 0, "sky")
  if (night) for (let i = 0; i < 6; i++) put(chance(i, Math.floor(t + i)) > 0.2 ? "·" : "+", 7 + chance(i, 1) * (cols - 22), Math.floor(chance(i, 2) * (AIR_ROWS - 1)), "sky")
  const pleased = food.some((p) => t - p.born < PLEASED)
  const eyes = pleased ? EYES.pleased : t % 4.3 < 0.25 ? EYES.shut : EYES.open
  put("/\\_/\\", cols - 9, 0, "cat")
  put(`( ${eyes} )`, cols - 10, 1, "cat")

  // Water line, then bubbles.
  for (let x = 0; x < cols; x++) put(WAVE[(x + Math.floor(t * 3)) % WAVE.length]!, x, AIR_ROWS - 1, "crest")
  const depth = bed - AIR_ROWS
  for (let i = 0; i < cols / 6; i++) {
    const rise = (t * (0.7 + chance(i, 5) * 0.8) + chance(i, 6) * depth) % depth
    put(BUBBLES[i % BUBBLES.length]!, chance(i, 7) * cols + Math.sin(t + i), Math.round(bed - 1 - rise), "water")
  }

  // Plants sway from the top, held at the foot.
  for (let slot = 0; slot * PLANT_GAP < cols; slot++) {
    const plant = spec.plants[Math.floor(chance(slot, 11) * spec.plants.length)]!
    const x = slot * PLANT_GAP + Math.round(chance(slot, 12) * (PLANT_GAP - plant[0]!.length))
    plant.forEach((row, i) => {
      const height = plant.length - 1 - i
      const lean = height > 1 ? Math.round(Math.sin(t * 1.2 + slot) * 0.6) : 0
      put(row, x + lean, bed - 1 - height, slot % 2 ? "bloom" : "plant")
    })
  }
  for (let x = 0; x < cols; x++) put(spec.floor[(x * 3) % spec.floor.length]!, x, bed, "floor")

  // Swimmers go round, one lane each.
  spec.fish.forEach((shape, i) => {
    const right = i % 2 === 0
    const lap = cols + shape.length * 2
    const way = (t * (2.2 + chance(i, 21) * 2.4) + chance(i, 22) * lap) % lap
    const x = right ? way - shape.length : cols - way
    put(right ? shape : turned(shape), x, AIR_ROWS + ((i * 2 + (i > 2 ? 1 : 0)) % Math.max(1, depth - 1)), "fish")
  })
  for (const p of food) put("•", p.at * (cols - 1), Math.min(bed - 1, AIR_ROWS + Math.floor((t - p.born) * SINK)), "food")
  return cells
}
