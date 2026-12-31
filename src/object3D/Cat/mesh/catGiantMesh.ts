/**
 * Rig and behaviour of the giant cat leaning over the tank: which joints it
 * has, and how it watches, breathes, blinks and swats. The body itself is
 * generated (`fish/gen/cat`) and dressed in `fish/scene/tankCat.ts`; pivots
 * come from the same `cat.json`, so shape and joints cannot drift apart.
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

/** Runtime procedural animation state for the giant cat mesh (gaze, hunt, swat, tail/breathing phase). */
export interface CatAnimationState {
  huntCommit: number // 0 (calm) -> 1 (intense hunt)
  pupilDilation: number // 0.18 (thin slit) -> 0.85 (huge round pupil)
  swatProgress: number // 0 (idle) -> 1 (mid-strike) -> 0 (recovered)
  swatTarget: Vec3 | null
  gazeTarget: Vec3
  currentGaze: Vec3
  lastSwatTime: number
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
  /** Deterministic jitter stream for blink timing / ear twitch — see stepCatAnimation. */
  rand: () => number
}

/** How far the neck turns; the eyes do the rest, so the face stays in sight. */
const MAX_YAW = 0.7
const MAX_PITCH = 0.5

/** Rest angles of the tail, base to tip: out to the side, then up in a hook. */
const TAIL_REST = { side: -0.95, curl: 0.19 }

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
  const hitBox = new THREE.Mesh(new THREE.SphereGeometry(9, 10, 8), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }))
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

/** Initializes a zeroed CatAnimationState for the giant cat mesh. */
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
    blinkTimer: 2.5,
    isBlinking: false,
    earTwitchL: 0,
    earTwitchR: 0,
    lookX: 0,
    lookY: 0,
    lid: 0,
    pawWaterDist: 10,
    rand: makeXorshift32(0x5eedc47),
  }
}

/** Advances the giant cat's procedural gaze, hunt/swat, and idle animation by one timestep. */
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
    onWaterSplash?: (pos: Vec3) => void
  },
): void {
  const { t, dt, catWorldPos, targetPos, isHunting, triggerSwat, onWaterSplash } = params

  // 1. Hunt Commitment & Alertness
  const targetHunt = isHunting || (targetPos !== null && targetPos.y > catWorldPos.y - 18) ? 1 : 0
  state.huntCommit += (targetHunt - state.huntCommit) * Math.min(1, dt * 3.5)

  // 2. Gaze Target & Head IK
  if (targetPos) {
    state.gazeTarget = targetPos
  } else {
    // Ambient wandering gaze across the tank
    state.gazeTarget = {
      x: catWorldPos.x - 14 + Math.sin(t * 0.4) * 12,
      y: catWorldPos.y - 6 + Math.sin(t * 0.7) * 4,
      z: Math.cos(t * 0.5) * 10,
    }
  }

  // Smooth lerp current gaze
  const gazeLerpSpeed = state.huntCommit > 0.5 ? 6.0 : 3.0
  state.currentGaze.x += (state.gazeTarget.x - state.currentGaze.x) * Math.min(1, dt * gazeLerpSpeed)
  state.currentGaze.y += (state.gazeTarget.y - state.currentGaze.y) * Math.min(1, dt * gazeLerpSpeed)
  state.currentGaze.z += (state.gazeTarget.z - state.currentGaze.z) * Math.min(1, dt * gazeLerpSpeed)

  // Compute relative angle to target from head pivot
  const dx = state.currentGaze.x - params.gazeOrigin.x
  const dy = state.currentGaze.y - params.gazeOrigin.y
  const dz = state.currentGaze.z - params.gazeOrigin.z
  const horizontalDist = Math.hypot(dx, dz)

  // Continuous FOV attention falloff for targets behind the cat:
  // When target is in front (dz > 0), visibility is 1.0.
  // As target moves into rear hemisphere (dz < 0), visibility smoothly tapers to 0.0 at direct rear.
  // This eliminates extreme head snapping and jitter when orbiting the camera behind the cat.
  const forwardCos = horizontalDist > 0.001 ? dz / horizontalDist : 1.0
  const fovFactor = Math.max(0, Math.min(1, (forwardCos + 0.35) / 0.7))
  const visibility = fovFactor * fovFactor * (3 - 2 * fovFactor) // smoothstep

  // Head yaw & pitch
  const rawYaw = Math.atan2(dx, Math.max(0.001, dz))
  const clampedYaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, rawYaw)) * visibility
  const rawPitch = -Math.atan2(dy, Math.max(1, horizontalDist))
  const clampedPitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, rawPitch)) * visibility

  parts.headPivot.rotation.y = clampedYaw
  parts.headPivot.rotation.x = clampedPitch + Math.sin(t * 1.8) * 0.02 * visibility
  parts.headPivot.rotation.z = Math.sin(t * 1.1) * 0.03 * visibility - clampedYaw * 0.15

  // 3. Breathing & Spine Posture (Hunting Crouch)
  const crouch = state.huntCommit * 0.55
  const breath = Math.sin(t * 1.6) * 0.06 * (1 - crouch * 0.7)

  parts.rig.position.y = -crouch + breath
  parts.rig.position.z = crouch * 0.4
  parts.body.rotation.x = crouch * 0.12

  // Butt-wiggle preparation before strike
  if (state.huntCommit > 0.7 && state.swatProgress === 0) {
    state.buttWiggle = Math.sin(t * 14) * 0.12 * state.huntCommit
  } else {
    state.buttWiggle *= 0.85
  }
  parts.body.rotation.z = state.buttWiggle

  // 4. Blinking, pupils and gaze
  state.blinkTimer -= dt
  if (state.blinkTimer <= 0) {
    state.isBlinking = true
    if (state.blinkTimer <= -0.14) {
      state.isBlinking = false
      state.blinkTimer = 2.5 + (state.rand() + 1) * 0.5 * 4.0
    }
  }

  state.lid += ((state.isBlinking ? 1 : 0) - state.lid) * Math.min(1, dt * 28)

  // Growing/dilating pupils: expands from thin slit (0.2) to wide big sphere (0.8) when hunting!
  const targetPupil = 0.22 + state.huntCommit * 0.6 + Math.sin(t * 1.8) * 0.05
  state.pupilDilation += (targetPupil - state.pupilDilation) * Math.min(1, dt * 5.0)

  // Pupil micro-shift inside eye socket towards gaze direction
  const eyeShiftX = Math.max(-0.22, Math.min(0.22, (rawYaw - clampedYaw) * 0.3 + rawYaw * 0.08)) * visibility
  const eyeShiftY = Math.max(-0.22, Math.min(0.22, (rawPitch - clampedPitch) * 0.3 + rawPitch * 0.08)) * visibility

  state.lookX = eyeShiftX
  state.lookY = eyeShiftY

  // 5. Ears: Alert / Twitching
  if ((state.rand() + 1) * 0.5 < 0.015) state.earTwitchL = 0.35
  if ((state.rand() + 1) * 0.5 < 0.015) state.earTwitchR = 0.35
  state.earTwitchL *= 0.88
  state.earTwitchR *= 0.88

  const earAlert = state.huntCommit * -0.3
  parts.earL.rotation.x = earAlert + Math.sin(t * 3.0) * state.earTwitchL
  parts.earL.rotation.z = -state.huntCommit * 0.1
  parts.earR.rotation.x = earAlert + Math.cos(t * 3.0) * state.earTwitchR
  parts.earR.rotation.z = state.huntCommit * 0.1

  // 6. Swatting / Hunting Strike Action
  if (triggerSwat && state.swatProgress === 0 && t - state.lastSwatTime > 1.2) {
    state.swatProgress = 0.01
    state.lastSwatTime = t
    state.swatTarget = targetPos ?? {
      x: catWorldPos.x - 4,
      y: catWorldPos.y - 1,
      z: catWorldPos.z + 2,
    }
  }

  if (state.swatProgress > 0) {
    state.swatProgress += dt * 2.8 // strike speed

    if (state.swatProgress < 0.45) {
      // Wind-up & lunge downward
      const prog = state.swatProgress / 0.45
      parts.pawActive.rotation.x = -prog * 0.8
      parts.pawActive.rotation.z = prog * 0.4
      parts.pawActiveForearm.rotation.x = -prog * 0.6
      parts.pawActiveHand.rotation.x = prog * 1.1
    } else if (state.swatProgress < 0.65) {
      // Strike impact & water dip
      const prog = (state.swatProgress - 0.45) / 0.2
      parts.pawActive.rotation.x = -0.8 + prog * 1.2
      parts.pawActive.rotation.z = 0.4 - prog * 0.2
      parts.pawActiveForearm.rotation.x = -0.6 + prog * 0.9
      parts.pawActiveHand.rotation.x = 1.1 - prog * 0.4

      // Trigger splash at lowest point of strike
      if (prog > 0.4 && onWaterSplash && state.swatTarget) {
        onWaterSplash(state.swatTarget)
      }
    } else if (state.swatProgress < 1.0) {
      // Recovery back to rim
      const prog = (state.swatProgress - 0.65) / 0.35
      parts.pawActive.rotation.x = 0.4 * (1 - prog)
      parts.pawActive.rotation.z = 0.2 * (1 - prog)
      parts.pawActiveForearm.rotation.x = 0.3 * (1 - prog)
      parts.pawActiveHand.rotation.x = 0.7 * (1 - prog)
    } else {
      state.swatProgress = 0
    }
  } else {
    // Idle / Hunting hover for active paw
    const hoverDip = state.huntCommit * 0.65
    parts.pawActive.rotation.x = -hoverDip * 0.4 + Math.sin(t * 2.2) * 0.06
    parts.pawActive.rotation.z = hoverDip * 0.2 + Math.sin(t * 1.5) * 0.04
    parts.pawActiveForearm.rotation.x = hoverDip * 0.25
    parts.pawActiveHand.rotation.x = hoverDip * 0.3
  }

  // 7. Tail: a wave that runs to the tip, faster while hunting
  const tailSpeed = 1.2 + state.huntCommit * 3.6
  const tailAmp = 0.24 + state.huntCommit * 0.35

  const numSegs = parts.tailSegments.length
  for (let i = 0; i < numSegs; i++) {
    const seg = parts.tailSegments[i]
    if (!seg) continue

    const phase = i * 0.52
    const segAmp = tailAmp * (0.4 + (i / numSegs) * 0.9)

    // S-curve sinuous wave
    seg.rotation.y = Math.sin(t * tailSpeed - phase) * segAmp
    seg.rotation.z = i === 0 ? TAIL_REST.side : TAIL_REST.curl
    seg.rotation.x = Math.cos(t * tailSpeed * 0.5 - phase) * (segAmp * 0.5)

    // High frequency predator twitch at the fluffy tip
    if (i >= numSegs - 2 && state.huntCommit > 0.5) {
      seg.rotation.y += Math.sin(t * 15.0) * 0.24 * state.huntCommit
      seg.rotation.z += Math.cos(t * 15.0) * 0.18 * state.huntCommit
    }
  }
}
