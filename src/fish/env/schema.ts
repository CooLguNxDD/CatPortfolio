/** Schema of `environments.json`; the gate validates against it, the app imports only types. */
import { z } from "zod"

const Hex = z.string().regex(/^#[0-9a-f]{6}$/i)
const Range = z.tuple([z.number(), z.number()])
/** [low tier, high tier] */
const Tiers = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])
const V3 = z.tuple([z.number(), z.number(), z.number()])
const Share = z.number().min(0).max(1)

export const WaterMoodSchema = z
  .object({
    /** Colour of endless water looking down, level and up. */
    deep: Hex,
    mid: Hex,
    top: Hex,
    sunGlow: Hex,
    /** Light lost per unit of water, RGB. */
    sigma: V3,
    /** What is left of sunlight at the bottom of the tank. */
    depthTint: Hex,
    sun: z.object({ color: Hex, intensity: z.number().nonnegative(), dir: V3 }).strict(),
    ambient: z.object({ top: Hex, side: Hex, ground: Hex, window: z.number(), intensity: z.number() }).strict(),
    caustic: z.object({ color: Hex, strength: z.number(), size: z.number().positive(), speed: z.number() }).strict(),
    /** Visible light beams, 0 none .. 1 strong. */
    shafts: z.number().min(0).max(2),
    exposure: z.number().positive(),
    /** [strength, radius, threshold] */
    bloom: V3,
    /** Strength of the lamps on the seabed and of the glowing motes: 0 off .. 1 full. */
    lamps: Share,
    motes: Share,
  })
  .strict()

export const GroundSchema = z
  .object({
    low: Hex,
    high: Hex,
    steep: Hex,
    patch: Hex,
    patchCover: Share,
    /** Sand ripples: [per unit, strength] */
    ripple: Range,
    /** Hills: [size, height] per layer. */
    relief: z.array(Range).max(4),
    /** The seabed rises around the tank: from/to in tank half-sizes. */
    wall: z.object({ from: z.number(), to: z.number(), height: z.number(), rough: z.number() }).strict(),
  })
  .strict()

/** Copies of a prop that give light when the mood turns the lamps on. */
export const LampSchema = z
  .object({
    /** How many of the copies light up what is around them. */
    count: Tiers,
    /** One per copy, in turn. */
    colors: z.array(Hex).min(1),
    /** Units until the light is gone. */
    reach: z.number().positive(),
    /** Where the light sits, as a share of the prop's height. */
    at: z.number(),
    /** The prop's glowing parts take the lamp's colour, and go out with it. */
    paints: z.boolean().optional(),
  })
  .strict()

export const ScatterSchema = z
  .object({
    prop: z.string(),
    count: Tiers,
    /** Ring around the middle, in tank half-sizes: 0 centre, 1 the glass. */
    edge: Range.optional(),
    /** Grow on top of an earlier prop instead of the ground. */
    on: z.string().optional(),
    /** Share placed behind the middle, seen from the opening view. */
    back: Share.optional(),
    /** Instances per clump. */
    clump: z.number().int().positive().optional(),
    scale: Range,
    /** Share of the size buried. */
    sink: z.number(),
    /** Random lean, radians. */
    lean: z.number().optional(),
    /** Random roll for loose things, radians. */
    tilt: z.number().optional(),
    /** Faces the opening view, give or take this many radians; any way round when left out. */
    turn: z.number().positive().optional(),
    /** Random hue and brightness change. */
    tint: Share.optional(),
    /** Constant brightness multiplier. */
    shade: z.number().optional(),
    /** Beyond the glass: drawn only while under water, at low detail. */
    far: z.boolean().optional(),
    lamp: LampSchema.optional(),
  })
  .strict()
  .refine((s) => s.edge !== undefined || s.on !== undefined, "needs `edge` or `on`")

export const SchoolSchema = z
  .object({
    species: z.string(),
    count: Tiers,
    groups: z.number().int().positive(),
    scale: Range,
    y: Range,
    spread: z.number().positive(),
    /** Path half-sizes in x and z. */
    path: Range,
    speed: z.number().positive(),
  })
  .strict()

/** The tank's controls while this environment is shown. */
export const HudSchema = z
  .object({
    accent: Hex,
    /** Text pictures of what grows here, top row first, all rows equally wide. */
    plants: z.array(z.array(z.string().min(1).max(7)).min(1).max(5).refine((rows) => new Set(rows.map((r) => r.length)).size === 1, "rows differ in width")).min(1),
    /** Swimmers, facing right. */
    fish: z.array(z.string().min(1).max(8)).min(1),
    /** Repeating seabed characters. */
    floor: z.string().min(1).max(8),
  })
  .strict()

export const EnvironmentSchema = z
  .object({
    label: z.string().max(20),
    hint: z.string().max(60),
    swatch: z.tuple([Hex, Hex]),
    hud: HudSchema,
    ground: GroundSchema,
    scatter: z.array(ScatterSchema),
    schools: z.array(SchoolSchema),
    particles: z.object({ snow: Tiers, snowSize: z.number(), bubbles: Tiers, vents: z.number().int(), color: Hex, glow: Share }).strict(),
    /** Glowing balls adrift in the water, lit by the mood's `motes`. */
    motes: z.object({ count: Tiers, size: Range, colors: z.array(Hex).min(1) }).strict(),
    /** Glowing trails behind the fish, 0 off. */
    wake: Share,
    day: WaterMoodSchema,
    night: WaterMoodSchema,
  })
  .strict()

export const EnvironmentsSchema = z.record(z.string().regex(/^[a-z][a-z-]*$/), EnvironmentSchema)

export type WaterMood = z.infer<typeof WaterMoodSchema>
export type GroundSpec = z.infer<typeof GroundSchema>
export type ScatterSpec = z.infer<typeof ScatterSchema>
export type SchoolSpec = z.infer<typeof SchoolSchema>
export type HudSpec = z.infer<typeof HudSchema>
export type TankEnvironment = z.infer<typeof EnvironmentSchema>
