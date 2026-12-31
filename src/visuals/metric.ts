/** Pure helpers over fish metrics: lookup by label, and a number to count up to. */

import type { FishSpecimenInput } from "@/blocks/fishTankLayout"

export interface Metric {
  label: string
  value: string
}

export interface ParsedMetric {
  prefix: string
  value: number
  decimals: number
  suffix: string
}

/** Below this, counting up is a flicker rather than a motion. */
const MIN_COUNT_UP = 5

const ONE_NUMBER = /^([^\d]*)(\d[\d,]*(?:\.\d+)?)([^\d]*)$/

export function findMetric(fish: FishSpecimenInput, label: string): Metric | null {
  const key = label.trim().toLowerCase()
  return fish.metrics?.find((m) => m.label.trim().toLowerCase() === key) ?? null
}

/** Split "−30%" into its number and its dressing. Null unless there is exactly one number. */
export function parseMetric(raw: string): ParsedMetric | null {
  const m = ONE_NUMBER.exec(raw.trim())
  if (!m) return null
  const digits = m[2].replace(/,/g, "")
  return {
    prefix: m[1],
    value: Number(digits),
    decimals: digits.split(".")[1]?.length ?? 0,
    suffix: m[3],
  }
}

/** The text of a metric part-way (0..1) through its count-up; the authored text at 1. */
export function metricAt(raw: string, progress: number): string {
  const p = parseMetric(raw)
  if (!p || progress >= 1 || p.value < MIN_COUNT_UP) return raw
  const n = (p.value * Math.max(0, progress)).toFixed(p.decimals)
  return `${p.prefix}${n}${p.suffix}`
}
