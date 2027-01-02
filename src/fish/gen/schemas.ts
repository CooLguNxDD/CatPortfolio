/**
 * Schemas of every asset document (props and creatures). The gate validates
 * the JSON against these (`__tests__/assets.test.ts`); generators import only
 * the inferred types, so zod never lands in the worker bundle.
 */
import { z } from "zod"

const Hex = z.string().regex(/^#[0-9a-f]{6}$/i)
const Range = z.tuple([z.number(), z.number()])
const V3 = z.tuple([z.number(), z.number(), z.number()])

export const SurfaceSchema = z
  .object({
    color: Hex,
    tip: Hex,
    tone: Range,
    growth: z.array(z.object({ color: Hex, patch: z.number().positive(), cover: z.number().min(0).max(1), up: z.number() }).strict()).optional(),
    glow: z.number().min(0).max(1).optional(),
    occlusion: Range,
  })
  .strict()

/** A solid is meshed at `cells` lattice cells along its longest side: [low tier, high tier]. */
const Cells = z.tuple([z.number().int().min(8), z.number().int().min(8)])

export const RockParams = z
  .object({
    size: V3,
    blocks: z.number().int().min(1).max(6),
    planes: z.number().int().min(8).max(40),
    round: z.number().min(0),
    octaves: z.array(Range).max(4),
    strata: Range.optional(),
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const BranchParams = z
  .object({
    /** Branches leaving the root, and how often each one forks. */
    roots: z.number().int().min(1).max(12),
    depth: z.number().int().min(0).max(4),
    forks: Range,
    length: Range,
    shrink: z.number().min(0.3).max(1),
    radius: Range,
    spread: z.number(),
    lift: z.number(),
    kink: z.number().min(0),
    blend: z.number().min(0),
    knob: Range,
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const PlateParams = z
  .object({
    radius: z.number().positive(),
    height: z.number().positive(),
    tiers: z.number().int().min(1).max(5),
    thick: z.number().positive(),
    ripple: z.number().min(0),
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const BrainParams = z
  .object({
    size: V3,
    /** Groove spacing and depth in units. */
    groove: Range,
    valley: Hex,
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const TubesParams = z
  .object({
    count: z.number().int().min(1).max(16),
    height: Range,
    radius: Range,
    wall: z.number().positive(),
    lean: z.number().min(0),
    spread: z.number().min(0),
    flare: z.number(),
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const ColumnParams = z
  .object({
    radius: z.number().positive(),
    height: z.number().positive(),
    flutes: z.number().int().min(0).max(32),
    /** 0 whole .. 1 broken off low. */
    broken: z.number().min(0).max(1),
    capital: z.boolean(),
    lying: z.boolean(),
    octaves: z.array(Range).max(3),
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const ArchParams = z
  .object({
    span: z.number().positive(),
    height: z.number().positive(),
    depth: z.number().positive(),
    thick: z.number().positive(),
    block: z.number().positive(),
    broken: z.number().min(0).max(1),
    octaves: z.array(Range).max(3),
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const ChimneyParams = z
  .object({
    spires: z.number().int().min(1).max(8),
    height: Range,
    radius: Range,
    octaves: z.array(Range).max(4),
    ember: Hex,
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const LanternParams = z
  .object({
    height: z.number().positive(),
    /** Half the width of the roof. */
    width: z.number().positive(),
    octaves: z.array(Range).max(3),
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const ClamParams = z
  .object({
    radius: z.number().positive(),
    /** How far the upper shell stands open, radians. */
    open: z.number().min(0.2).max(1.4),
    ribs: z.number().int().min(3).max(16),
    /** Pearl size as a share of the shell. */
    pearl: z.number().min(0.1).max(0.4),
    nacre: Hex,
    mantle: Hex,
    cells: Cells,
    surface: SurfaceSchema,
  })
  .strict()

export const StarParams = z
  .object({ arms: z.number().int().min(3).max(9), radius: z.number().positive(), cells: Cells, surface: SurfaceSchema })
  .strict()

export const BladesParams = z
  .object({
    count: z.tuple([z.number().int(), z.number().int()]),
    height: Range,
    width: Range,
    root: z.number().min(0),
    curl: z.number(),
    wave: z.number(),
    segments: z.tuple([z.number().int(), z.number().int()]),
    color: Hex,
    tip: Hex,
    sway: z.number().min(0),
  })
  .strict()

export const KelpParams = z
  .object({
    height: Range,
    stipes: z.number().int().min(1).max(8),
    blades: z.tuple([z.number().int(), z.number().int()]),
    bladeLength: Range,
    bladeWidth: z.number().positive(),
    bulb: z.number().min(0),
    color: Hex,
    tip: Hex,
    sway: z.number().min(0),
  })
  .strict()

export const RosetteParams = z
  .object({
    leaves: z.tuple([z.number().int(), z.number().int()]),
    length: Range,
    width: z.number().positive(),
    stem: z.number().min(0).max(1),
    lean: Range,
    fold: z.number(),
    color: Hex,
    tip: Hex,
    vein: Hex,
    sway: z.number().min(0),
  })
  .strict()

export const StemParams = z
  .object({
    stems: z.tuple([z.number().int(), z.number().int()]),
    height: Range,
    whorls: z.number().int().min(2),
    perWhorl: z.number().int().min(2),
    leaf: Range,
    root: z.number().min(0),
    color: Hex,
    tip: Hex,
    sway: z.number().min(0),
  })
  .strict()

export const FanParams = z
  .object({
    radius: z.number().positive(),
    depth: z.tuple([z.number().int(), z.number().int()]),
    twig: Range,
    color: Hex,
    tip: Hex,
    glow: z.number().min(0).max(1),
    sway: z.number().min(0),
  })
  .strict()

export const TentaclesParams = z
  .object({
    count: z.tuple([z.number().int(), z.number().int()]),
    length: Range,
    radius: Range,
    base: z.number().positive(),
    /** Column height under the crown; 0 sits on the sand. */
    column: z.number().min(0),
    spread: z.number(),
    bulb: z.number().min(0),
    color: Hex,
    tip: Hex,
    column_color: Hex,
    glow: z.number().min(0).max(1),
    sway: z.number().min(0),
  })
  .strict()

export const ShellParams = z
  .object({ radius: z.number().positive(), turns: z.number().positive(), color: Hex, tip: Hex, ribs: z.number().int().min(0) })
  .strict()

/** Generator id → params schema. One row per generator module function. */
export const PROP_SCHEMAS = {
  rock: RockParams,
  branch: BranchParams,
  plate: PlateParams,
  brain: BrainParams,
  tubes: TubesParams,
  column: ColumnParams,
  arch: ArchParams,
  chimney: ChimneyParams,
  lantern: LanternParams,
  clam: ClamParams,
  star: StarParams,
  blades: BladesParams,
  kelp: KelpParams,
  rosette: RosetteParams,
  stem: StemParams,
  fan: FanParams,
  tentacles: TentaclesParams,
  shell: ShellParams,
} as const

export type GeneratorId = keyof typeof PROP_SCHEMAS
export type Params<K extends GeneratorId> = z.infer<(typeof PROP_SCHEMAS)[K]>
export type SurfaceDoc = z.infer<typeof SurfaceSchema>

export interface PropSpec<K extends GeneratorId = GeneratorId> {
  generator: K
  seed: number
  /** How many differently seeded shapes to make. */
  variants: number
  params: Params<K>
}

export const PropSpecSchema = z
  .object({
    generator: z.enum(Object.keys(PROP_SCHEMAS) as [GeneratorId, ...GeneratorId[]]),
    seed: z.number().int().nonnegative(),
    variants: z.number().int().min(1).max(4),
    params: z.unknown(),
  })
  .strict()
  .superRefine((spec, ctx) => {
    const r = PROP_SCHEMAS[spec.generator].safeParse(spec.params)
    if (!r.success) for (const issue of r.error.issues) ctx.addIssue({ ...issue, path: ["params", ...issue.path] })
  })

// ---------------------------------------------------------------------------
// Creatures
// ---------------------------------------------------------------------------

const Points = z.array(Range).min(2)

/** One paint layer over the skin; `kind` picks the painter in skin.ts. */
export const SkinLayerSchema = z.discriminatedUnion("kind", [
  /** Belly/back split: `at` in -1 belly .. 1 back. */
  z.object({ kind: z.literal("counter"), color: Hex, at: z.number(), soft: z.number(), strength: z.number() }).strict(),
  /** Vertical bands: centres and half-widths along the body, optional edge line. */
  z.object({ kind: z.literal("bands"), color: Hex, bands: z.array(z.tuple([z.number(), z.number(), z.number()])), edge: Hex.optional(), edgeWidth: z.number().optional(), wobble: z.number() }).strict(),
  /** Lengthwise stripes between two heights. */
  z.object({ kind: z.literal("stripe"), color: Hex, y: z.number(), width: z.number(), from: z.number(), to: z.number(), bend: z.number(), soft: z.number() }).strict(),
  /** Cell spots. */
  z.object({ kind: z.literal("spots"), color: Hex, size: z.number(), cover: z.number(), up: z.number(), soft: z.number() }).strict(),
  /** A region along the body (head, tail). */
  z.object({ kind: z.literal("region"), color: Hex, from: z.number(), to: z.number(), soft: z.number(), strength: z.number() }).strict(),
  /** Gill slits. */
  z.object({ kind: z.literal("gills"), color: Hex, at: z.number(), count: z.number().int(), gap: z.number(), y: z.number(), height: z.number() }).strict(),
])
export type SkinLayer = z.infer<typeof SkinLayerSchema>

export const FinSchema = z
  .object({
    /** Which edge it grows from. */
    on: z.enum(["back", "belly", "tail", "side", "chest"]),
    /** Start and end along the body (0 nose, 1 tail base). */
    from: z.number(),
    to: z.number(),
    /** Height profile over the fin's own length, in body lengths. */
    height: Points,
    /** Backward sweep of the tip, in fin heights. */
    sweep: z.number(),
    /** Fork depth for tails: 0 round .. 1 deeply forked. */
    fork: z.number().optional(),
    /** Vertical place of side fins, -1 belly .. 1 back. */
    y: z.number().optional(),
    /** Side fins: angle away from the body, radians. */
    splay: z.number().optional(),
    /** Side fins: how far the rays open like a hand fan, radians. */
    fan: z.number().optional(),
    /** Rows drawn as spines or soft rays. */
    rays: z.number().int(),
    flutter: z.number(),
    color: Hex,
    edge: Hex,
    /** 0 clear membrane .. 1 solid (sharks). */
    solid: z.number().min(0).max(1),
  })
  .strict()
export type Fin = z.infer<typeof FinSchema>

const EyeSchema = z.object({ at: z.number(), y: z.number(), size: z.number(), iris: Hex }).strict()

const Motion = z
  .object({
    /** Tail sweep in body lengths, wave count along the body, beats per second at cruise. */
    amp: z.number(),
    waves: z.number(),
    rate: z.number(),
    /** Share of the body that stays stiff from the nose. */
    stiff: z.number(),
  })
  .strict()

const Base = {
  name: z.string(),
  latin: z.string(),
  family: z.string(),
  /** Body length in units at scale 1. */
  length: z.number().positive(),
  /** Flat facets of the body: [light, detailed]. Fewer is chunkier. */
  facets: z.tuple([z.number().int().min(24), z.number().int().min(24)]),
  skin: z.object({ base: Hex, layers: z.array(SkinLayerSchema), gloss: z.number().min(0).max(1), glow: z.number().min(0).max(1) }).strict(),
  motion: Motion,
}

export const FishSpecSchema = z
  .object({
    ...Base,
    plan: z.literal("fish"),
    body: z.object({ back: Points, belly: Points, width: Points, square: z.number(), mouth: z.number(), teeth: z.number().int().optional() }).strict(),
    fins: z.array(FinSchema),
    eye: EyeSchema,
    /** Glowing lure on a stalk (anglerfish). */
    lure: z.object({ length: z.number(), size: z.number(), color: Hex }).strict().optional(),
  })
  .strict()

export const RaySpecSchema = z
  .object({
    ...Base,
    plan: z.literal("ray"),
    wing: z.object({ span: z.number(), lead: Points, trail: Points, thick: z.number(), tip: z.number() }).strict(),
    horns: z.number().min(0),
    tail: z.number(),
    eye: EyeSchema,
    belly: Hex,
  })
  .strict()

export const TurtleSpecSchema = z
  .object({
    ...Base,
    plan: z.literal("turtle"),
    shell: z.object({ width: z.number(), height: z.number(), rim: Hex, plate: Hex, line: Hex }).strict(),
    flipper: z.object({ front: z.number(), back: z.number(), chord: z.number() }).strict(),
    head: z.number(),
    eye: EyeSchema,
    belly: Hex,
  })
  .strict()

export const JellySpecSchema = z
  .object({
    ...Base,
    plan: z.literal("jelly"),
    bell: z.object({ radius: z.number(), height: z.number(), lobes: z.number().int() }).strict(),
    arms: z.object({ count: z.number().int(), length: z.number(), frill: z.number() }).strict(),
    tentacles: z.object({ count: z.number().int(), length: z.number() }).strict(),
    rim: Hex,
  })
  .strict()

export const CreatureSpecSchema = z.discriminatedUnion("plan", [FishSpecSchema, RaySpecSchema, TurtleSpecSchema, JellySpecSchema])
export type CreatureSpec = z.infer<typeof CreatureSpecSchema>
export type FishSpec = z.infer<typeof FishSpecSchema>
export type RaySpec = z.infer<typeof RaySpecSchema>
export type TurtleSpec = z.infer<typeof TurtleSpecSchema>
export type JellySpec = z.infer<typeof JellySpecSchema>
