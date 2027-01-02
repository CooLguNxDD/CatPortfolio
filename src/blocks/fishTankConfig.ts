/**
 * Numeric tuning of the tank's camera, picking, particles, feeding, name tags
 * and cat. Where else numbers live:
 *  - `fishTankLayout.ts`: tank size, swim paths and orbit math;
 *  - `fish/env/environments.json`: water, light, seabed and schools;
 *  - `fish/gen/*.json`: the shapes and skins of everything alive;
 *  - `FishTankCanvas.tsx`: swimming and steering constants, next to the
 *    measurements that justify them.
 */

// ---------------------------------------------------------------------------
// Camera / raycast feel
// ---------------------------------------------------------------------------

export const CAMERA_CONFIG = {
  fov: 58,
  near: 0.1,
  far: 400,
  maxPixelRatio: 2,
  nonImmersiveHeightPx: 320,
  immersiveFallbackWidth: 640,
  immersiveFallbackHeight: 480,
  /** Above this viewport width, a focused fish frames off-center instead of dead-center. */
  dossierSideOffsetBreakpointPx: 820,
  dossierSideOffset: 4.8,
  idleDriftFreq: 0.12,
  idleDriftAmp: 0.06,
  dragYawSensitivity: 0.005,
  dragPitchSensitivity: 0.004,
  wheelZoomSensitivity: 0.02,
  /** Keep the surface camera outside the mascot's oversized head. */
  surfaceMinRadius: 26,
  /** Tall screens step back so both ears fit beside each other. */
  portraitSurfaceZoom: 0.84,
  surfaceReturnThreshold: 0.05,
  submergedThreshold: 0.95,
  targetSnapDistance: 0.08,
  diveArcStart: 0.01,
  diveArcEnd: 0.99,
  /** Camera-height-to-immersion normalizer (audio filter sweep + composer wobble). */
  immersionDepthDivisor: 6,
  immersionEpsilon: 0.02,
  audioUpdateIntervalSec: 0.066,
  clickDragTolerancePx: 6,
} as const

export const RAYCAST_CONFIG = {
  pointerSentinel: -9999,
  unprojectZ: 0.5,
  dirZEpsilon: 0.0001,
  /** Surface-stage pick plane, as a fraction of TANK_HALF_D. */
  surfacePickPlaneFrac: 0.4,
  fallbackRayLength: 20,
} as const

// ---------------------------------------------------------------------------
// Particle systems
// ---------------------------------------------------------------------------

export const PARTICLE_CONFIG = {
  /** Shared soft-round sprite texture size for bubbles/motes/wake. */
  spriteSize: 64,
} as const

export const WAKE_CONFIG = {
  countHigh: 280,
  countLow: 100,
  initY: -9999,
  initColor: { r: 0.2, g: 0.8, b: 1.0 },
  pointSize: 2.4,
  emissionBase: 0.35,
  emissionSpeedMul: 0.45,
  emissionBoostMul: 0.3,
  emissionDiveGate: 0.4,
  particleSizeGlowMul: 1.6,
  particleSizeBase: 0.9,
  particleSizeBoostMul: 1.6,
  maxLifeBase: 1.3,
  maxLifeBoostMul: 0.6,
} as const

// ---------------------------------------------------------------------------
// Shockwave & food-pellet interaction
// ---------------------------------------------------------------------------

export const SHOCKWAVE_CONFIG = {
  poolSize: 5,
  ringInnerRadius: 0.5,
  ringOuterRadius: 0.9,
  ringSegments: 32,
  baseOpacity: 0.6,
  initR: 1,
  maxR: 18,
  spawnOpacity: 0.75,
  floorOffset: 0.38,
  growthRate: 16,
  fadeMul: 0.75,
} as const

export const PELLET_CONFIG = {
  geoRadius: 0.5,
  geoWidthSegments: 8,
  geoHeightSegments: 8,
  emissiveIntensity: 0.9,
  roughness: 0.3,
  maxLive: 25,
  spawnSpreadXFrac: 1.3,
  spawnSpreadZFrac: 1.3,
  spawnYOffset: 0.5,
  fallSpeedBase: 1.4,
  fallSpeedRand: 0.8,
  swayFreq: 2.5,
  swayAmp: 0.35,
  restFloorOffset: 0.4,
  maxAge: 16,
  shrinkRate: 0.85,
  removalScaleThreshold: 0.05,
  mouthEatRadiusMul: 4.5,
  boostGlowOnEat: 1.0,
  dropHeightAboveCursor: 4,
} as const

// ---------------------------------------------------------------------------
// Fish-highlight interaction (day/night-invariant part; see FishTankTuning
// below for the floor/multiplier fields that DO vary by theme)
// ---------------------------------------------------------------------------

export const INTERACTION_CONFIG = {
  scaleMulHot: 1.06,
  scaleMulDim: 0.72,
  scaleMulDimThreshold: 0.5,
  boostScaleMul: 0.15,
  opacityDimThreshold: 0.3,
  opacityDimValue: 0.35,
  opacityBaseFloor: 0.75,
  opacityLitMul: 0.25,
  boostDecayRate: 0.8,
} as const

/** Project tags (fish/labelLayout.ts decides, components/fish/FishTags.tsx draws). */
export const LABEL_CONFIG = {
  diveGateProg: 0.55,
  yOffsetMul: 1.9,
  /** Room for the line between fish and tag. */
  dropPx: 13,
  ndcCullX: 1.1,
  ndcCullY: 1.1,
  litVisibilityThreshold: 0.35,
  litRankBonus: 40,
  /** A tag that already shows its name wins a tie, so names do not swap back and forth. */
  heldRankBonus: 4,
  /** Farther fish show their animal only; the second number is where a name is given up again. */
  nameReach: [72, 80],
  animalSize: [38, 27],
  paddingRightPx: 10,
  room: { grow: 12, keep: 3 },
  hoverEverySec: 0.1,
  /** Controls the tags keep clear of, and how often their places are read. */
  controls: ".ft-toolbar, .ft-console, .ft-sonar, .ft-bathymetry, .view-switch, .ft-surface-pill, .ft-ask-dock",
  controlsEverySec: 0.4,
} as const

export const CAT_CONFIG = {
  rotationYOffset: 0,
  huntCursorDistance: 28,
  trackDistance: 35,
  huntDistance: 24,
  huntYOffset: 14,
  swatDistance: 13,
  swatYOffset: 6,
} as const

export const POST_CONFIG = {
  /** Frame-delta ceiling — prevents multi-second physics snaps after a frozen/backgrounded tab. */
  dtClampSec: 0.05,
  wobbleBase: 0.35,
  wobbleProgMul: 0.65,
} as const

export const ANCHOR_CONFIG = {
  worldRadiusMul: 2.4,
  minRadius: 24,
  xEpsilon: 2,
  yEpsilon: 2,
  rEpsilon: 4,
  sentinel: -9999,
} as const

export const SONAR_CONFIG = {
  diveGate: 0.4,
  updateIntervalSec: 0.1,
} as const
