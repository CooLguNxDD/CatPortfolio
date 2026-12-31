/** Pick the scene and the headline number for a fish. Pure; no React. */

import snapshot from "@/content/visuals.json"
import { VisualsSchema, type SceneSpec } from "@/content/visualsSchema"
import type { FishSpecimenInput } from "@/blocks/fishTankLayout"
import { findMetric, parseMetric, type Metric } from "./metric"

export const VISUALS = VisualsSchema.parse(snapshot)

/** Largest number of things a scene draws for one metric. */
const MAX_DRAWN = 60

export interface ResolvedScene {
  /** Null = no authored scene, or its numbers are missing: draw the plain specimen. */
  spec: SceneSpec | null
  /** Value of the spec's `count` metric, when it has one. */
  count: number
  short: string
  headline: Metric | null
  alt: string
}

/**
 * A scene only shows what the fish itself says: when the metric it counts is
 * absent (a tailored bake can reword metrics), the specimen picture replaces it.
 */
export function resolveScene(
  fish: FishSpecimenInput,
  scenes: Record<string, SceneSpec> = VISUALS.scenes,
): ResolvedScene {
  const authored = Object.hasOwn(scenes, fish.slug) ? scenes[fish.slug] : null
  const counted = authored && "count" in authored ? findMetric(fish, authored.count) : null
  const parsed = counted ? parseMetric(counted.value) : null
  const needsCount = Boolean(authored && "count" in authored)
  const spec = needsCount && !parsed ? null : authored
  return {
    spec,
    count: Math.min(MAX_DRAWN, Math.round(parsed?.value ?? 0)),
    short: authored?.short ?? fish.title,
    headline: (authored && findMetric(fish, authored.headline)) ?? fish.metrics?.[0] ?? null,
    alt: spec?.alt ?? `A fish for ${fish.title}.`,
  }
}
