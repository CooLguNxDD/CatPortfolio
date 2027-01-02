/**
 * Rig and behaviour of the giant cat leaning over the tank: which joints it
 * has, and how it watches, breathes, blinks, cycles calm cute idle animations
 * and swats. The body itself is generated (`fish/gen/cat`) and dressed in
 * `fish/scene/tankCat.ts`; pivots come from the same `cat.json`, so shape and
 * joints cannot drift apart.
 */

import * as THREE from "three"
import type { Vec3 } from "@/blocks/fishTankLayout"
import { makeXorshift32 } from "@/fish/audioMath"
import { CAT_SPEC } from "@/fish/gen/cat/build"

/** The moving joints. Each one is an empty group until its mesh arrives. */
export interface CatParts {
  group: THREE.Group
  rig: THREE.Group
  body: THREE.Group
  headPivot: THREE.Group
  earL: THREE.Group
  earR: THREE.Group
  eyeL: THREE.Group
  eyeR: THREE.Group
  pawActive: THREE.Group
  pawActiveForearm: THREE.Group
  pawActiveHand: THREE.Group
  tailSegments: THREE.Group[]
  hitBox: THREE.Mesh
}

/** Named idle gestures that play between calm resting periods. */
export type CatIdleAction =
  | "rest"
  | "curious_tilt"
  | "slow_blink"
  | "ear_flick"
  | "paw_knead"
  | "sleepy_stretch"

/** Runtime procedural animation state for the giant cat mesh (gaze, idle gestures, hunt, swat, tail/breathing). */
export interface CatAnimationState {
  huntCommit: number // 0 (calm) -> 1 (attentive watch)
  pupilDilation: number // 0.22 (relaxed) -> 0.80 (wide curious/hunting pupil)
  swatProgress: number // 0 (idle) -> 1 (completed strike)
  swatTarget: Vec3 | null
  gazeTarget: Vec3
  currentGaze: Vec3
  lastSwatTime: number
  /** Gentle torso sway (radians); stays calm and bounded even while hunting. */
  buttWiggle: number
  blinkTimer: number
  isBlinking: boolean
  earTwitchL: number
  earTwitchR: number
  /** Pupil offset inside the eye, and lid 0 open .. 1 shut. */
  lookX: number
  lookY: number
  lid: number
  pawWaterDist: number
  /** Active idle gesture and its normalized progress [0..1]. */
  idleAction: CatIdleAction
  idleElapsed: number
  idleDuration: number
  idleCooldown: number
  idleSide: -1 | 1
  lastIdleAction: CatIdleAction
  /** Deterministic jitter stream for blink timing and idle gesture scheduling. */
  rand: () => number
}

/** How far the neck turns; the eyes do the rest, so the face stays in sight. */
const MAX_YAW = 0.65
const MAX_PITCH = 0.45

/** Rest angles of the tail, base to tip: out to the side, then up in a hook. */
const TAIL_REST = { side: -0.95, curl: 0.19 }

/** Idle gestures cycled during calm periods, with duration (seconds). */
const IDLE_ACTIONS: readonly { action: Exclude<CatIdleAction, "rest">; duration: number }[] = [
  { action: "curious_tilt", duration: 2.8 },
  { action: "slow_blink", duration: 1.9 },
  { action: "ear_flick", duration: 0.5 },
  { action: "paw_knead", duration: 2.5 },
  { action: "sleepy_stretch", duration: 2.9 },
]

/** Frame-rate-independent exponential smoothing factor for rate `k` (1/s). */
function damp(dt: number, k: number): number {
  return 1 - Math.exp(-Math.max(0, dt) * k)
}

/** Smooth cubic step on [0, 1]. */
function smooth01(u: number): number {
  const x = Math.max(0, Math.min(1, u))
  return x * x * (3 - 2 * x)
}

/** Smooth ease-in, hold, ease-out bell on u ∈ [0, 1] with ramp width `edge`. */
function smoothBell(u: number, edge = 0.25): number {
  if (u <= 0 || u >= 1) return 0
  if (u < edge) return smooth01(u / edge)
  if (u > 1 - edge) return smooth01((1 - u) / edge)
  return 1
}

/** Uniform sample in [0, 1) from the signed deterministic stream. */
function unitRand(state: CatAnimationState): number {
  return Math.max(0, Math.min(0.999999, (state.rand() + 1) * 0.5))
}

/** Builds the joint tree. The origin is the water line under the cat. */
export function buildGiantCatRig(): { group: THREE.Group; parts: CatParts } {
  const { pivots, tail } = CAT_SPEC
  const joint = (name: string, parent: THREE.Object3D, at: readonly number[] = [0, 0, 0]) => {
    const g = new THREE.Group()
    g.name = name
    g.position.set(at[0]!, at[1]!, at[2]!)
    parent.add(g)
    return g
  }
  const group = new THREE.Group()
  group.name = "giant_cat"
  const rig = joint("cat_rig", group)
  const body = joint("cat_body", rig)
  const headPivot = joint("cat_head_pivot", body, pivots.head)
  const pawActive = joint("paw", rig, pivots.shoulder)
  const pawActiveForearm = joint("cat_paw_active_forearm", pawActive, pivots.elbow)
  const tailSegments: THREE.Group[] = []
  let parent = joint("cat_tail", body, pivots.tail)
  for (let i = 0; i < tail.bones; i++) {
    parent = joint(`tail_seg_${i}`, parent, i === 0 ? [0, 0, 0] : [0, tail.length, 0])
    tailSegments.push(parent)
  }
  const hitBox = new THREE.Mesh(
    new THREE.SphereGeometry(9, 10, 8),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  )
  hitBox.name = "cat_hit"
  hitBox.position.set(0, 18, 4)
  group.add(hitBox)

  const parts: CatParts = {
    group,
    rig,
    body,
    headPivot,
    earL: joint("earL", headPivot, pivots.earL),
    earR: joint("earR", headPivot, pivots.earR),
    eyeL: joint("eyeL", headPivot, pivots.eyeL),
    eyeR: joint("eyeR", headPivot, pivots.eyeR),
    pawActive,
    pawActiveForearm,
    pawActiveHand: joint("cat_paw_active_hand", pawActiveForearm, pivots.wrist),
    tailSegments,
    hitBox,
  }
  return { group, parts }
}

/** Initializes a calm CatAnimationState for the giant cat mesh. */
export function createCatAnimationState(): CatAnimationState {
  return {
    huntCommit: 0,
    pupilDilation: 0.24,
    swatProgress: 0,
    swatTarget: null,
    gazeTarget: { x: 0, y: 0, z: 0 },
    currentGaze: { x: 0, y: 0, z: 0 },
    lastSwatTime: -999,
    buttWiggle: 0,
    blinkTimer: 3.2,
    isBlinking: false,
    earTwitchL: 0,
    earTwitchR: 0,
    lookX: 0,
    lookY: 0,
    lid: 0,
    pawWaterDist: 10,
    idleAction: "rest",
    idleElapsed: 0,
    idleDuration: 0,
    idleCooldown: 3.2,
    idleSide: 1,
    lastIdleAction: "rest",
    rand: makeXorshift32(0x5eedc47),
  }
}

/** Picks the next idle gesture without repeating the previous one. */
function startNextIdleAction(state: CatAnimationState): void {
  const candidates = IDLE_ACTIONS.filter((a) => a.action !== state.lastIdleAction)
  const pick = candidates[Math.floor(unitRand(state) * candidates.length)] ?? IDLE_ACTIONS[0]!
  state.idleAction = pick.action
  state.lastIdleAction = pick.action
  state.idleElapsed = 0
  state.idleDuration = pick.duration
  state.idleSide = unitRand(state) < 0.5 ? -1 : 1
}

/** Advances the giant cat's procedural gaze, cute idle gestures, hunt/swat, and tail animation by one timestep. */
export function stepCatAnimation(
  parts: CatParts,
  state: CatAnimationState,
  params: {
    t: number
    dt: number
    catWorldPos: Vec3
    /** Where its eyes are, in world units. */
    gazeOrigin: Vec3
    targetPos: Vec3 | null
    isHunting: boolean
    triggerSwat?: boolean
    /** Trigger an affectionate slow blink + head tilt (e.g. when the visitor pets/clicks the cat). */
    triggerPet?: boolean
    onWaterSplash?: (pos: Vec3) => void
  },
): void {
  const { t, dt, catWorldPos, targetPos, isHunting, triggerSwat, triggerPet, onWaterSplash } = params

  // 1. Calm Attention / Hunting Commitment
  // Only enter attentive hunting posture when explicitly hunting (never merely because
  // a pointer rests in the upper viewport).
  const targetHunt = isHunting ? 1 : 0
  state.huntCommit += (targetHunt - state.huntCommit) * damp(dt, 2.6)

  // 2. Choreographed Cute Idle Gesture State Machine
  if (triggerPet && state.swatProgress === 0) {
    state.idleAction = "slow_blink"
    state.lastIdleAction = "slow_blink"
    state.idleElapsed = 0
    state.idleDuration = 2.0
    state.idleSide = unitRand(state) < 0.5 ? -1 : 1
  }

  if (state.swatProgress > 0) {
    // Pause idle gestures cleanly while swatting.
    state.idleAction = "rest"
    state.idleElapsed = 0
  } else if (state.idleAction === "rest") {
    state.idleCooldown -= dt
    if (state.idleCooldown <= 0) {
      startNextIdleAction(state)
    }
  } else {
    state.idleElapsed += dt
    if (state.idleElapsed >= state.idleDuration) {
      state.idleAction = "rest"
      state.idleElapsed = 0
      state.idleDuration = 0
      state.idleCooldown = 4.5 + unitRand(state) * 4.5
    }
  }

  const u = state.idleDuration > 0 ? Math.min(1, state.idleElapsed / state.idleDuration) : 0
  // Softly attenuate sleepy gestures if the cat is actively hunting a fish.
  const calmGate = 1 - state.huntCommit * 0.65
  const tiltEnv = state.idleAction === "curious_tilt" ? smoothBell(u, 0.24) : 0
  const slowBlinkEnv = state.idleAction === "slow_blink" ? smoothBell(u, 0.28) : 0
  const earFlickEnv = state.idleAction === "ear_flick" ? smoothBell(u, 0.35) : 0
  const pawKneadEnv = state.idleAction === "paw_knead" ? smoothBell(u, 0.2) * calmGate : 0
  const stretchEnv = state.idleAction === "sleepy_stretch" ? smoothBell(u, 0.25) * calmGate : 0

  // 3. Gaze Target & Smooth Head IK
  if (targetPos) {
    state.gazeTarget = targetPos
  } else {
    // Slow, dreamy wandering gaze across the tank
    state.gazeTarget = {
      x: catWorldPos.x - 14 + Math.sin(t * 0.22) * 10,
      y: catWorldPos.y - 6 + Math.sin(t * 0.34) * 3,
      z: Math.cos(t * 0.26) * 8,
    }
  }

  const gazeRate = state.huntCommit > 0.5 ? 4.2 : 2.2
  const gazeAlpha = damp(dt, gazeRate)
  state.currentGaze.x += (state.gazeTarget.x - state.currentGaze.x) * gazeAlpha
  state.currentGaze.y += (state.gazeTarget.y - state.currentGaze.y) * gazeAlpha
  state.currentGaze.z += (state.gazeTarget.z - state.currentGaze.z) * gazeAlpha

  const dx = state.currentGaze.x - params.gazeOrigin.x
  const dy = state.currentGaze.y - params.gazeOrigin.y
  const dz = state.currentGaze.z - params.gazeOrigin.z
  const horizontalDist = Math.hypot(dx, dz)

  // Continuous FOV attention falloff for targets behind the cat so orbiting behind
  // the mascot smoothly relaxes the head to forward neutral without snapping.
  const forwardCos = horizontalDist > 0.001 ? dz / horizontalDist : 1.0
  const fovFactor = Math.max(0, Math.min(1, (forwardCos + 0.35) / 0.7))
  const visibility = fovFactor * fovFactor * (3 - 2 * fovFactor)

  const rawYaw = Math.atan2(dx, Math.max(0.001, dz))
  const clampedYaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, rawYaw)) * visibility
  const rawPitch = -Math.atan2(dy, Math.max(1, horizontalDist))
  const clampedPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, rawPitch)) * visibility

  const breathPhase = t * 1.35 // ~4.6s calm breath cycle
  const idleHeadPitch = slowBlinkEnv * 0.07 - stretchEnv * 0.14
  const idleHeadRoll = state.idleSide * (tiltEnv * 0.22 + slowBlinkEnv * 0.06)

  parts.headPivot.rotation.y = clampedYaw
  parts.headPivot.rotation.x = clampedPitch + Math.sin(breathPhase) * 0.012 * visibility + idleHeadPitch
  parts.headPivot.rotation.z =
    Math.sin(t * 0.55) * 0.015 * visibility - clampedYaw * 0.14 + idleHeadRoll

  // 4. Slow Breathing & Cozy Posture (No frantic high-frequency shake)
  const crouch = state.huntCommit * 0.28
  const breath = Math.sin(breathPhase) * 0.14 * (1 - crouch * 0.4)

  parts.rig.position.y = -crouch + breath + stretchEnv * 0.26
  parts.rig.position.z = crouch * 0.25 - stretchEnv * 0.12
  parts.body.rotation.x = crouch * 0.08 - stretchEnv * 0.07

  // Keep a very subtle, slow breathing weight-shift instead of a rapid shake.
  const targetSway = Math.sin(t * 0.7) * 0.012 + state.idleSide * tiltEnv * 0.025
  state.buttWiggle += (targetSway - state.buttWiggle) * damp(dt, 4.0)
  parts.body.rotation.z = state.buttWiggle

  // 5. Natural Blinking, Slow Happy Blinks & Pupils
  state.blinkTimer -= dt
  if (state.blinkTimer <= 0) {
    state.isBlinking = true
    if (state.blinkTimer <= -0.15) {
      state.isBlinking = false
      // Occasional soft double-blink, otherwise calm 3.5..7.5s pause.
      state.blinkTimer = unitRand(state) < 0.16 ? 0.24 : 3.5 + unitRand(state) * 4.0
    }
  }

  const targetLid = Math.max(
    state.isBlinking ? 1 : 0,
    slowBlinkEnv * 0.92,
    stretchEnv * 0.72,
  )
  const lidRate = state.isBlinking ? 22 : 9
  state.lid += (targetLid - state.lid) * damp(dt, lidRate)

  // Pupils widen softly when curious or hunting, relax during sleepy slow blinks.
  const targetPupil = Math.max(
    0.18,
    Math.min(
      0.85,
      0.24 + state.huntCommit * 0.54 + tiltEnv * 0.12 - stretchEnv * 0.08 + Math.sin(breathPhase) * 0.015,
    ),
  )
  state.pupilDilation += (targetPupil - state.pupilDilation) * damp(dt, 4.0)

  const eyeShiftX = Math.max(-0.22, Math.min(0.22, (rawYaw - clampedYaw) * 0.3 + rawYaw * 0.08)) * visibility
  const eyeShiftY = Math.max(-0.22, Math.min(0.22, (rawPitch - clampedPitch) * 0.3 + rawPitch * 0.08)) * visibility
  state.lookX = eyeShiftX
  state.lookY = eyeShiftY

  // 6. Expressive, Calm Ears (Gentle perk, single-ear flick, relaxed tilt)
  const flickL = earFlickEnv > 0 && state.idleSide < 0 ? Math.sin(u * Math.PI) * 0.26 : 0
  const flickR = earFlickEnv > 0 && state.idleSide > 0 ? Math.sin(u * Math.PI) * 0.26 : 0
  state.earTwitchL += (flickL - state.earTwitchL) * damp(dt, 18)
  state.earTwitchR += (flickR - state.earTwitchR) * damp(dt, 18)

  const earAlert = -state.huntCommit * 0.16
  const earRelax = (slowBlinkEnv * 0.14 + stretchEnv * 0.22)
  const tiltEarL = state.idleSide < 0 ? -tiltEnv * 0.12 : tiltEnv * 0.08
  const tiltEarR = state.idleSide > 0 ? -tiltEnv * 0.12 : tiltEnv * 0.08

  parts.earL.rotation.x = earAlert + tiltEarL - state.earTwitchL
  parts.earL.rotation.z = -state.huntCommit * 0.06 + earRelax + state.earTwitchL * 0.5
  parts.earR.rotation.x = earAlert + tiltEarR - state.earTwitchR
  parts.earR.rotation.z = state.huntCommit * 0.06 - earRelax - state.earTwitchR * 0.5

  // 7. Playful Paw Swat & Cozy Idle Kneading
  if (triggerSwat && state.swatProgress === 0 && t - state.lastSwatTime > 1.4) {
    state.swatProgress = 0.01
    state.lastSwatTime = t
    state.swatTarget = targetPos ?? {
      x: catWorldPos.x - 4,
      y: catWorldPos.y - 1,
      z: catWorldPos.z + 2,
    }
  }

  if (state.swatProgress > 0) {
    state.swatProgress += dt * 2.4

    if (state.swatProgress < 0.45) {
      const prog = smooth01(state.swatProgress / 0.45)
      parts.pawActive.rotation.x = -prog * 0.72
      parts.pawActive.rotation.z = prog * 0.34
      parts.pawActiveForearm.rotation.x = -prog * 0.55
      parts.pawActiveHand.rotation.x = prog * 0.95
    } else if (state.swatProgress < 0.65) {
      const prog = smooth01((state.swatProgress - 0.45) / 0.2)
      parts.pawActive.rotation.x = -0.72 + prog * 1.08
      parts.pawActive.rotation.z = 0.34 - prog * 0.18
      parts.pawActiveForearm.rotation.x = -0.55 + prog * 0.82
      parts.pawActiveHand.rotation.x = 0.95 - prog * 0.35

      if (prog > 0.4 && onWaterSplash && state.swatTarget) {
        onWaterSplash(state.swatTarget)
      }
    } else if (state.swatProgress < 1.0) {
      const prog = smooth01((state.swatProgress - 0.65) / 0.35)
      parts.pawActive.rotation.x = 0.36 * (1 - prog)
      parts.pawActive.rotation.z = 0.16 * (1 - prog)
      parts.pawActiveForearm.rotation.x = 0.27 * (1 - prog)
      parts.pawActiveHand.rotation.x = 0.6 * (1 - prog)
    } else {
      state.swatProgress = 0
    }
  } else {
    // Calm resting paw with occasional gentle biscuit-knead curl on the rim.
    const hoverDip = state.huntCommit * 0.35
    const kneadWave = pawKneadEnv * (0.5 - 0.5 * Math.cos(u * Math.PI * 4))
    parts.pawActive.rotation.x = -hoverDip * 0.32 - kneadWave * 0.22 + Math.sin(breathPhase) * 0.015
    parts.pawActive.rotation.z = hoverDip * 0.12 + kneadWave * 0.12
    parts.pawActiveForearm.rotation.x = hoverDip * 0.18 - kneadWave * 0.28
    parts.pawActiveHand.rotation.x = hoverDip * 0.22 + kneadWave * 0.48
  }

  // 8. Languid, Graceful Tail Sweep (Slow idle arc, gentle curious tip curl)
  const tailSpeed = 0.7 + state.huntCommit * 0.65
  const tailAmp = 0.13 + state.huntCommit * 0.08 + slowBlinkEnv * 0.03

  const numSegs = parts.tailSegments.length
  for (let i = 0; i < numSegs; i++) {
    const seg = parts.tailSegments[i]
    if (!seg) continue

    const frac = numSegs > 1 ? i / (numSegs - 1) : 0
    const phase = i * 0.46
    const segAmp = tailAmp * (0.35 + frac * 0.85)

    seg.rotation.y = Math.sin(t * tailSpeed - phase) * segAmp
    seg.rotation.z = i === 0 ? TAIL_REST.side : TAIL_REST.curl
    seg.rotation.x = Math.cos(t * tailSpeed * 0.5 - phase) * (segAmp * 0.45)

    // Soft, gentle tip sway when watching closely (never a rapid buzz).
    if (i >= numSegs - 2 && state.huntCommit > 0.4) {
      seg.rotation.y += Math.sin(t * 2.4) * 0.055 * state.huntCommit
      seg.rotation.z += Math.cos(t * 2.4) * 0.035 * state.huntCommit
    }
  }
}
