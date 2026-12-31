import { z } from "zod"

/**
 * Contract of `design/visuals.yaml` → `src/content/visuals.json`: the motion
 * language, the words of the story and the tank, and one animated scene per project.
 * Page content, not a layout block: no Python mirror to sync.
 */

const text = z.string().trim().min(1).max(160)
const label = z.string().trim().min(1).max(14)
/** Name of a metric on the fish (`metrics[].label`), never the value itself. */
const metricRef = z.string().trim().min(1).max(40)
const ease = z.tuple([z.number(), z.number(), z.number(), z.number()])
const units = z.number().int().min(1).max(60)

const base = { short: z.string().trim().min(1).max(18), headline: metricRef, alt: text }

/** One member per picture. A new kind = a member here + a row in `src/visuals/registry.ts`. */
export const SceneSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("hub"), ...base, count: metricRef, hub: label, sources: z.array(label).min(1).max(4) }).strict(),
  z.object({ kind: z.literal("cut"), ...base, count: metricRef, before: label, after: label }).strict(),
  z.object({ kind: z.literal("chat"), ...base, left: label, right: label, hub: label }).strict(),
  z.object({ kind: z.literal("switchboard"), ...base, count: metricRef, from: label, to: label }).strict(),
  z.object({ kind: z.literal("migrate"), ...base, from: label, to: label, layers: z.array(label).min(1).max(3) }).strict(),
  z.object({ kind: z.literal("autoscale"), ...base, modes: z.array(label).min(2).max(3) }).strict(),
  z.object({ kind: z.literal("funnel"), ...base, from: label, to: label }).strict(),
  z.object({ kind: z.literal("gate"), ...base, agents: z.array(label).min(2).max(4), gate: label, target: label }).strict(),
])

const blockTypes = z.array(z.string().min(1))

export const VisualsSchema = z.object({
  version: z.literal(1),
  motion: z.object({
    unitMs: z.number().int().min(50).max(1000),
    micro: units, enter: units, hero: units, flow: units, drift: units,
    staggerMs: z.number().int().min(0).max(200),
    travelPx: z.number().int().min(0).max(64),
    easeOut: ease,
    easeInOut: ease,
    playAt: z.number().min(0).max(1),
  }).strict(),
  story: z.object({
    headline: text, sub: text, tankCta: text, deepTitle: text, foldTitle: text, moreTitle: text,
    words: z.object({ more: text, less: text, ask: text, search: text, empty: text, reset: text }).strict(),
    stationLimit: z.number().int().min(1).max(40),
    absorbs: z.object({ always: blockTypes, untailored: blockTypes }).strict(),
    folds: blockTypes,
  }).strict(),
  scenes: z.record(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), SceneSchema),
  tank: z.object({ sub: text, dive: text, swipe: text, search: text }).strict(),
  ask: z.object({ footnote: text }).strict(),
  tour: z.array(z.object({
    id: z.enum(["welcome", "dive", "explore", "find"]), title: text, mouse: text, touch: text,
  }).strict()).length(4),
}).strict()

export type Visuals = z.infer<typeof VisualsSchema>
export type SceneSpec = z.infer<typeof SceneSchema>
export type SceneKind = SceneSpec["kind"]
export type SceneOf<K extends SceneKind> = Extract<SceneSpec, { kind: K }>
