/**
 * Colours of the tank's controls, taken from the water around them. Pure.
 * The environment gives the hue; contrast is not left to taste: every text
 * colour is pushed until it reads on the panel.
 */
import type { TankEnvironment } from "./schema"

type Rgb = readonly [number, number, number]

const BLACK: Rgb = [0, 0, 0]
const WHITE: Rgb = [255, 255, 255]
/** Lowest contrast against the panel, WCAG ratio. */
const READS = { ink: 11, dim: 5.5, accent: 6 } as const
/** Share moved per try, and the most tries. */
const PUSH = 0.08
const TRIES = 40

const parse = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb
const print = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i]! - v) * t) as unknown as Rgb

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as unknown as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two `#rrggbb` colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(parse(a)), luminance(parse(b))].sort((p, q) => q - p) as [number, number]
  return (x + 0.05) / (y + 0.05)
}

/** Move `c` toward `to` until it reads on `on`. */
function push(c: Rgb, to: Rgb, on: Rgb, ratio: number): Rgb {
  let out = c
  for (let i = 0; i < TRIES && contrast(print(out), print(on)) < ratio; i++) out = mix(out, to, PUSH)
  return out
}

export interface HudPalette {
  bg: string
  card: string
  raised: string
  fg: string
  dim: string
  line: string
  accent: string
  glow: string
}

export function hudPalette(env: TankEnvironment, phase: "day" | "night"): HudPalette {
  const mood = env[phase]
  const ink = mix(parse(mood.top), WHITE, 0.82)
  const card = push(mix(mix(parse(mood.deep), parse(mood.mid), 0.3), BLACK, 0.25), BLACK, ink, READS.ink)
  const accent = push(parse(env.hud.accent), WHITE, card, READS.accent)
  return {
    bg: print(mix(card, BLACK, 0.4)),
    card: print(card),
    raised: print(mix(card, parse(mood.mid), 0.22)),
    fg: print(ink),
    dim: print(push(mix(ink, card, 0.4), WHITE, card, READS.dim)),
    line: print(mix(card, parse(mood.top), 0.3)),
    accent: print(accent),
    glow: print(push(parse(mood.top), WHITE, card, READS.dim)),
  }
}
