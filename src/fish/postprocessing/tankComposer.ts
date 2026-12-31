/**
 * Tank post-processing chain.
 *
 *   WaterPass     scene, light beams, distance blur (waterPass.ts)
 *     → Bloom     glow on emissive surfaces and the sun (high tier)
 *     → Wobble    underwater shimmer + chromatic split (high tier)
 *     → Output    tone mapping + sRGB
 *
 * Both tiers run the same scene; the low tier only spends less on it.
 */

import * as THREE from "three"
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js"
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js"
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js"
import { OutputPass } from "three/addons/postprocessing/OutputPass.js"

import type { WaterMood } from "@/fish/env/schema"
import type { WaterUniforms } from "@/fish/scene/water"
import { createUnderwaterShader, MAX_WOBBLE_OFFSET } from "@/fish/shaders/underwaterPass"
import { WaterPass, type WaterPassQuality } from "./waterPass"

export interface TankComposerOptions {
  width: number
  height: number
  /** fbm octaves compiled into the wobble pass. */
  octaves: number
  high: boolean
  /** Wobble is separately gated (it is also off for reduced motion). */
  wobble: boolean
}

/** Per-frame inputs — everything the passes need that changes over time. */
export interface TankFrameState {
  /** Shader clock, already multiplied by the tier time scale. */
  time: number
  /** Underwater wobble amount, 0..1. */
  wobble: number
  /** Distance from camera to the focused specimen; 0 is the resting lens. */
  focusDistance: number
  mood: WaterMood
}

export interface TankComposerBundle {
  render(state: TankFrameState): void
  setSize(width: number, height: number): void
  /** Fraction of the full resolution to render at. */
  setScale(scale: number): void
  /** Drop every effect that only polishes the picture; there is no way back. */
  simplify(): void
  /** Height of the drawing buffer, for point sizes. */
  pixelHeight(): number
  dispose(): void
}

const QUALITY: Record<"low" | "high", WaterPassQuality & { maxPixelRatio: number }> = {
  low: { samples: 2, shaftSteps: 10, shaftScale: 4, lens: false, maxPixelRatio: 1.5 },
  high: { samples: 4, shaftSteps: 22, shaftScale: 2, lens: true, maxPixelRatio: 1.5 },
}

export function createTankComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  water: WaterUniforms,
  options: TankComposerOptions,
): TankComposerBundle {
  const width = Math.max(1, Math.floor(options.width) || 1)
  const height = Math.max(1, Math.floor(options.height) || 1)
  const quality = QUALITY[options.high ? "high" : "low"]
  const pixelRatio = Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio)

  // Full-screen passes need no depth of their own; WaterPass owns the one that matters.
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
  const composer = new EffectComposer(renderer, target)

  const scenePass = new WaterPass(scene, camera, water, quality)
  composer.addPass(scenePass)
  const bloom = options.high ? new UnrealBloomPass(new THREE.Vector2(width, height), 0.3, 0.5, 0.85) : null
  if (bloom) composer.addPass(bloom)
  const wobble = options.high && options.wobble ? new ShaderPass(createUnderwaterShader(options.octaves)) : null
  if (wobble) composer.addPass(wobble)
  composer.addPass(new OutputPass())
  let bufferHeight = height
  let scale = 1
  let size: [number, number] = [width, height]
  const fit = () => {
    composer.setPixelRatio(pixelRatio * scale)
    composer.setSize(...size)
    bufferHeight = size[1] * pixelRatio * scale
    if (wobble) (wobble.uniforms.uAspect!.value as THREE.Vector2).set(1, size[1] / size[0])
  }
  fit()
  return {
    render({ time, wobble: amount, focusDistance, mood }) {
      scenePass.shafts = mood.shafts
      scenePass.focus = focusDistance
      renderer.toneMappingExposure = mood.exposure
      if (bloom) [bloom.strength, bloom.radius, bloom.threshold] = mood.bloom
      if (wobble) {
        wobble.uniforms.uTime!.value = time
        wobble.uniforms.uAmount!.value = Math.max(0, Math.min(1, amount)) * MAX_WOBBLE_OFFSET
      }
      composer.render()
    },
    setSize(w, h) {
      size = [Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h))]
      fit()
    },
    setScale(next) {
      scale = next
      fit()
    },
    simplify() {
      scenePass.simplify()
      for (const pass of [bloom, wobble]) if (pass) pass.enabled = false
    },
    pixelHeight: () => bufferHeight,
    dispose() {
      scenePass.dispose()
      bloom?.dispose()
      wobble?.dispose()
      target.dispose()
      composer.dispose()
    },
  }
}
