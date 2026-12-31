/**
 * Theme helpers for the fish tank.
 * Species → accent tokens; oklch CSS vars → RGB for three.js (browser resolve).
 */

import type { DomainIdType } from "@/content/schema"

/** Species (domain) → CSS custom property name (without --). */
export const SPECIES_TOKEN: Record<DomainIdType, string> = {
  ai: "accent-ai",
  devops: "accent-devops",
  mobile: "accent-mobile",
  platform: "accent-platform",
}

/** Human labels for domain chips (tank3d DOMAINS labels, WelTel taxonomy). */
export const DOMAIN_LABEL: Record<string, string> = {
  ai: "AI & Agents",
  devops: "DevOps & Infra",
  mobile: "Mobile",
  platform: "Platform",
  infra: "DevOps & Infra",
  web: "Fullstack",
  data: "Data",
}

/**
 * 3-letter nameplate tickers. Do not slice `species` — `devops`.slice(0,3)
 * is `DEV` and reads as a build badge on the public tank.
 */
export const SPECIES_TICKER: Record<string, string> = {
  ai: "AI",
  devops: "OPS",
  mobile: "APP",
  platform: "PLT",
  infra: "OPS",
  web: "WEB",
  data: "DAT",
}

export function speciesTicker(species: string): string {
  return SPECIES_TICKER[species] || species.slice(0, 3).toUpperCase()
}

/**
 * Parse OKLCH lightness from a CSS color string.
 * Returns null when the format is unrecognised.
 */
export function oklchLightness(color: string | undefined | null): number | null {
  if (!color || typeof color !== "string") return null
  const m = color.trim().match(/^oklch\(\s*([0-9.]+)/i)
  if (!m) return null
  const L = Number(m[1])
  return Number.isFinite(L) ? L : null
}

/**
 * True when the surface is light (paper theme etc.).
 * Garbage / unparseable → dark-safe default (false).
 */
export function isLightSurface(bg: string | undefined | null, threshold = 0.6): boolean {
  const L = oklchLightness(bg)
  if (L == null) return false
  return L > threshold
}

/** Fallback hex colours when CSS vars are unavailable (tests / SSR). */
export const SPECIES_FALLBACK_HEX: Record<DomainIdType, string> = {
  ai: "#fbbf24",
  devops: "#4ade80",
  mobile: "#f472b6",
  platform: "#22d3ee",
}

export const ALL_DOMAIN_IDS: DomainIdType[] = ["ai", "devops", "mobile", "platform"]

/**
 * Element whose computed style carries both theme vars (inherited from
 * <html>) and the picked accent — App.tsx puts `data-accent` on the app
 * shell `<div>`, not `<html>` (ThemeProvider's inline theme vars on
 * documentElement would otherwise beat an attribute selector there), so
 * this is where --amber actually resolves to the visitor's chosen accent.
 * Falls back to <html> when the shell hasn't mounted yet (tests / SSR).
 */
export function accentScopeElement(): HTMLElement {
  const shell =
    typeof document.querySelector === "function"
      ? document.querySelector<HTMLElement>("[data-accent]")
      : null
  return shell ?? document.documentElement
}

/** Read a CSS custom property from the accent scope (name without leading --). */
export function readCssToken(name: string, fallback = "", el?: HTMLElement): string {
  if (typeof getComputedStyle !== "function" || typeof document === "undefined") {
    return fallback
  }
  const target = el ?? accentScopeElement()
  const v = getComputedStyle(target)
    .getPropertyValue(name.startsWith("--") ? name : `--${name}`)
    .trim()
  return v || fallback
}

/**
 * Convert any CSS color (oklch, color-mix, hex, rgb) → 0xRRGGBB.
 * Uses the browser's color engine via canvas fillStyle — three.js cannot parse oklch.
 */
export function cssColorToHex(css: string | null | undefined, fallback = 0x888888): number {
  if (!css || typeof document === "undefined") return fallback
  const raw = css.trim()
  if (!raw) return fallback
  // Fast path for #rgb / #rrggbb
  const hexMatch = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hexMatch) {
    let h = hexMatch[1]
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]
    return Number.parseInt(h, 16)
  }
  try {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return fallback
    ctx.fillStyle = "#000000"
    ctx.fillStyle = raw
    // Resolved form is usually #rrggbb when the browser understands the colour.
    const resolved = String(ctx.fillStyle)
    if (resolved.startsWith("#") && resolved.length === 7) {
      return Number.parseInt(resolved.slice(1), 16)
    }
    // Fallback: paint + readback (handles rgb() resolved strings).
    ctx.fillStyle = raw
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return (r << 16) | (g << 8) | b
  } catch {
    return fallback
  }
}

/** Token name (without --) → 0xRRGGBB. */
export function tokenToHex(name: string, fallback: number): number {
  const css = readCssToken(name)
  if (!css) return fallback
  // var(--other) chains — resolve via a temporary element if needed
  if (css.startsWith("var(")) {
    return cssColorToHex(readCssToken(name.replace(/^--?/, ""), ""), fallback)
  }
  return cssColorToHex(css, fallback)
}

/** What the tank takes from the page theme; the water itself belongs to the environment. */
export interface TankThemePalette {
  light: boolean
  accent: number
  cyan: number
  /** The room around the tank: ceiling side and floor side. */
  roomTop: number
  roomLow: number
  /** Which half of the circadian cycle this palette was resolved for. */
  phase: CircadianPhase
  /** Swim multiplier of the schools: at night they drift instead of darting. */
  faunaTimeScale: number
}

/** Daylight lagoon vs midnight abyss. */
export type CircadianPhase = "day" | "night"

/** User-selectable circadian mode; `auto` follows the local clock. */
export type CircadianMode = "auto" | CircadianPhase

/** Local hours counted as daylight (inclusive start, exclusive end). */
const DAY_START_HOUR = 7
const DAY_END_HOUR = 19

/**
 * Resolve the circadian phase. An explicit mode always wins; `auto` (or an
 * unset mode) reads the local clock so an evening visitor lands in the abyss.
 */
export function resolveCircadianPhase(
  date: Date = new Date(),
  mode: CircadianMode = "auto",
): CircadianPhase {
  if (mode === "day" || mode === "night") return mode
  const hour = date.getHours()
  return hour >= DAY_START_HOUR && hour < DAY_END_HOUR ? "day" : "night"
}

/** Night school speed, and the dark blue a dark theme's room sinks into. */
const NIGHT_FAUNA_SCALE = 0.55
const NIGHT_ROOM = 0x0a3d62
const NIGHT_ROOM_MIX = 0.3

/**
 * Sample the live CSS theme into what the tank needs. A light theme always
 * keeps daylight: a midnight tank under a light page reads as broken.
 */
export function resolveTankThemePalette(phase: CircadianPhase = "day"): TankThemePalette {
  // Latte / paper parse as light from --bg OKLCH; garbage → dark-safe.
  const light = isLightSurface(readCssToken("bg", "oklch(0.243 0.030 284)"))
  const bg = tokenToHex("bg", light ? 0xe8e4dc : 0x2a241c)
  const cyan = tokenToHex("cyan", light ? 0x0891b2 : 0x22d3ee)
  const night = phase === "night" && !light
  const wall = light ? bg : mixHex(bg, 0x000000, 0.55)
  return {
    light,
    accent: tokenToHex("amber", light ? 0xd97706 : 0xfbbf24),
    cyan,
    roomTop: night ? mixHex(wall, NIGHT_ROOM, NIGHT_ROOM_MIX) : mixHex(wall, light ? 0xffffff : NIGHT_ROOM, light ? 0.35 : 0.12),
    roomLow: mixHex(wall, 0x000000, light ? 0.12 : 0.4),
    phase: night ? "night" : "day",
    faunaTimeScale: night ? NIGHT_FAUNA_SCALE : 1,
  }
}

/** Render budget for the tank's procedural shaders. */
export interface TankQuality {
  tier: "low" | "high"
  /** fbm octave count compiled into every tank shader. */
  octaves: number
  /** Fullscreen underwater wobble pass enabled. */
  wobble: boolean
  /** Multiplier on shader time — 0 freezes animation for reduce-motion users. */
  timeScale: number
  /** Shadow map resolution; 0 disables the shadow map entirely (low tier). */
  shadowMapSize: number
}

const HIGH_QUALITY: TankQuality = {
  tier: "high",
  octaves: 4,
  wobble: true,
  timeScale: 1,
  shadowMapSize: 2048,
}

const LOW_QUALITY: TankQuality = {
  tier: "low",
  octaves: 3,
  wobble: false,
  timeScale: 1,
  shadowMapSize: 0,
}

/** Safe media-query probe — SSR and bare-node tests have no matchMedia. */
function prefers(query: string): boolean {
  const mm = (globalThis as { matchMedia?: (q: string) => MediaQueryList }).matchMedia
  if (typeof mm !== "function") return false
  try {
    return mm.call(globalThis, query).matches
  } catch {
    return false
  }
}

/**
 * Resolve the shader budget from the device and the user's motion preference.
 * SSR / tests fall back to the full-quality defaults without throwing.
 */
export function resolveTankQuality(): TankQuality {
  const win = (globalThis as { devicePixelRatio?: number; innerWidth?: number })

  const coarse = prefers("(pointer: coarse)")
  const dense = (win.devicePixelRatio || 1) > 2 && (win.innerWidth || 1280) < 900
  const base = coarse || dense ? { ...LOW_QUALITY } : { ...HIGH_QUALITY }

  if (prefers("(prefers-reduced-motion: reduce)")) {
    base.timeScale = 0
    base.wobble = false
  }
  return base
}

/** Linear mix of two 0xRRGGBB colours (t = weight of b). */
export function mixHex(a: number, b: number, t: number): number {
  const u = Math.max(0, Math.min(1, t))
  const ar = (a >> 16) & 0xff
  const ag = (a >> 8) & 0xff
  const ab = a & 0xff
  const br = (b >> 16) & 0xff
  const bg = (b >> 8) & 0xff
  const bb = b & 0xff
  const r = Math.round(ar + (br - ar) * u)
  const g = Math.round(ag + (bg - ag) * u)
  const bl = Math.round(ab + (bb - ab) * u)
  return (r << 16) | (g << 8) | bl
}
