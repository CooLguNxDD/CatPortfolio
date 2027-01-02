/**
 * Draws the scene, then what only depth can tell: beams of sunlight marched
 * through the water (the same caustic field that lights the ground, so beams
 * land on their own light patches) and a lens that lets distance go soft.
 */
import * as THREE from "three"
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js"

import { FLOOR_Y, TANK_HALF_D, TANK_HALF_W, WATER_Y } from "@/blocks/fishTankLayout"
import { WATER_GLSL, waterUniforms, type WaterUniforms } from "@/fish/scene/water"

export interface WaterPassQuality {
  /** MSAA samples of the scene. */
  samples: number
  /** Beam steps per pixel and resolution divider. */
  shaftSteps: number
  shaftScale: number
  /** Depth of field on or off. */
  lens: boolean
}

/** How much the water itself lights up around a lamp. */
const LAMP_HAZE = 0.05

const VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }"

/** Full-screen quads are drawn by their own camera, so `cameraPosition` is not the scene's. */
const EYE = /* glsl */ `
  uniform vec3 uEye;
  #define cameraPosition uEye
`

const WORLD_AT = /* glsl */ `
  uniform sampler2D tDepth;
  uniform mat4 uUnproject;
  vec3 worldAt(vec2 uv, float z) {
    vec4 p = uUnproject * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
    return vec3(p) / p.w;
  }
`

/** Blur share at distance l: far water softens; with a locked fish, everything off its plane does. */
const LENS = /* glsl */ `
  float lensAt(float l, float focus) {
    float rest = smoothstep(60.0, 170.0, l) * 0.4;
    float locked = smoothstep(7.0, 32.0, abs(l - focus) - focus * 0.12);
    return focus > 0.0 ? max(rest, locked) : rest;
  }
`

export class WaterPass extends Pass {
  /** Beam strength 0..1. */
  shafts = 0.5
  /** Sharp distance in units, 0 = resting lens. */
  focus = 0
  private plain = false
  private beamStale = true
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly target: THREE.WebGLRenderTarget
  private readonly beam: THREE.WebGLRenderTarget
  private readonly soft: THREE.WebGLRenderTarget | null
  private readonly quality: WaterPassQuality
  private readonly quad = new FullScreenQuad()
  private readonly beamMat: THREE.ShaderMaterial
  private readonly softMat: THREE.ShaderMaterial
  private readonly outMat: THREE.ShaderMaterial
  private readonly unproject = new THREE.Matrix4()

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, water: WaterUniforms, quality: WaterPassQuality) {
    super()
    this.scene = scene
    this.camera = camera
    this.quality = quality
    this.needsSwap = true
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: quality.samples })
    this.target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)
    this.beam = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
    this.soft = quality.lens ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }) : null
    const depth = { tDepth: { value: this.target.depthTexture }, uUnproject: { value: this.unproject }, uEye: { value: camera.position } }

    this.beamMat = new THREE.ShaderMaterial({
      uniforms: { ...waterUniforms(water), ...depth, uStrength: { value: 0 }, uHaze: { value: 0 } },
      depthTest: false,
      depthWrite: false,
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uStrength;
        uniform float uHaze;
        ${EYE}
        ${WATER_GLSL}
        ${WORLD_AT}
        /** Broad light pattern at the surface, followed down along the sun. */
        float beamAt(vec3 p) {
          float above = ${WATER_Y.toFixed(1)} - p.y;
          vec2 q = (p.xz + uSunDir.xz / max(uSunDir.y, 0.2) * above) / (uCaustic.y * 3.4);
          float t = uTime * uCaustic.z * 0.35;
          float a = texture2D(uCausticMap, q + t * vec2(0.021, 0.013), 2.6).r;
          float b = texture2D(uCausticMap, mat2(0.8, 0.6, -0.6, 0.8) * q * 0.71 - t * vec2(0.017, 0.019), 2.6).r;
          return smoothstep(0.13, 0.5, a + b - 0.2);
        }
        void main() {
          vec3 end = worldAt(vUv, texture2D(tDepth, vUv).r);
          vec3 d = end - cameraPosition;
          float l = length(d);
          d /= l;
          l = min(l, mix(130.0, 90.0, uOpen));
          float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float stride = l / float(STEPS);
          float sum = 0.0;
          for (int i = 0; i < STEPS; i++) {
            float s = (float(i) + n) * stride;
            vec3 p = cameraPosition + d * s;
            if (p.y > ${WATER_Y.toFixed(1)}) continue;
            vec2 box = abs(p.xz) / vec2(${TANK_HALF_W.toFixed(1)}, ${TANK_HALF_D.toFixed(1)});
            float inside = max(uOpen, step(max(box.x, box.y), 1.0) * step(${(FLOOR_Y - 3).toFixed(1)}, p.y));
            float reach = exp(-(${WATER_Y.toFixed(1)} - p.y) * 0.028);
            sum += beamAt(p) * inside * reach * exp(-uSigma.g * s * 1.4);
          }
          // Beams brighten toward the sun.
          float phase = 0.35 + 1.6 * pow(max(dot(d, uSunDir), 0.0), 3.0);
          gl_FragColor = vec4(uSunGlow * mix(vec3(1.0), uWaterTop, 0.55) * sum * stride * phase * uStrength * 0.03 + lampHaze(cameraPosition, d, l) * uHaze, 1.0);
        }`,
      defines: { STEPS: quality.shaftSteps },
    })
    this.softMat = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: this.target.texture }, ...depth, uTexel: { value: new THREE.Vector2() }, uFocus: { value: 0 } },
      depthTest: false,
      depthWrite: false,
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tColor; uniform vec2 uTexel; uniform float uFocus;
        ${EYE}
        ${WORLD_AT}
        ${LENS}
        void main() {
          float own = lensAt(length(worldAt(vUv, texture2D(tDepth, vUv).r) - cameraPosition), uFocus);
          vec4 sum = vec4(texture2D(tColor, vUv).rgb, 1.0);
          for (int i = 1; i < 22; i++) {
            float r = sqrt(float(i) / 21.0);
            float a = float(i) * 2.39996;
            vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uTexel * 11.0 * own;
            // Sharp things nearby must not bleed into the blur.
            float c = lensAt(length(worldAt(uv, texture2D(tDepth, uv).r) - cameraPosition), uFocus);
            float w = smoothstep(0.0, 0.25, c) + 0.02;
            sum += vec4(min(texture2D(tColor, uv).rgb, vec3(6.0)), 1.0) * w;
          }
          gl_FragColor = vec4(sum.rgb / sum.a, own);
        }`,
    })
    this.outMat = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: this.target.texture }, tBeam: { value: this.beam.texture }, tSoft: { value: this.soft?.texture ?? null }, uTexel: { value: new THREE.Vector2() } },
      depthTest: false,
      depthWrite: false,
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D tColor; uniform sampler2D tBeam; uniform sampler2D tSoft; uniform vec2 uTexel;
        void main() {
          vec3 c = texture2D(tColor, vUv).rgb;
          #ifdef LENS_ON
            vec4 s = texture2D(tSoft, vUv);
            c = mix(c, s.rgb, smoothstep(0.05, 0.5, s.a));
          #endif
          vec3 b = texture2D(tBeam, vUv).rgb * 0.28;
          b += texture2D(tBeam, vUv + uTexel * vec2(1.4, 0.6)).rgb * 0.18;
          b += texture2D(tBeam, vUv + uTexel * vec2(-0.6, 1.4)).rgb * 0.18;
          b += texture2D(tBeam, vUv + uTexel * vec2(-1.4, -0.6)).rgb * 0.18;
          b += texture2D(tBeam, vUv + uTexel * vec2(0.6, -1.4)).rgb * 0.18;
          c += b;
          // Water mutes colour; a little of it comes back here.
          float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = max(mix(vec3(grey), c, 1.22), 0.0);
          vec2 q = vUv - 0.5;
          c *= 1.0 - dot(q, q) * 0.55;
          // A grain of noise hides 8-bit bands in the smooth water.
          float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
          c *= 1.0 + n * 0.02;
          gl_FragColor = vec4(max(c, 0.0), 1.0);
        }`,
      defines: quality.lens ? { LENS_ON: "" } : {},
    })
  }

  /** Water and scenery only: no beams, no lens, no smoothing. For machines without a real GPU. */
  simplify(): void {
    this.plain = true
    this.beamStale = true
    delete this.outMat.defines.LENS_ON
    this.outMat.needsUpdate = true
    this.target.samples = 0
    this.target.dispose()
  }

  override setSize(w: number, h: number): void {
    const s = this.quality.shaftScale
    this.target.setSize(w, h)
    this.beamStale = true
    this.beam.setSize(Math.max(1, Math.round(w / s)), Math.max(1, Math.round(h / s)))
    this.soft?.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1))
    ;(this.softMat.uniforms.uTexel!.value as THREE.Vector2).set(1 / w, 1 / h)
    ;(this.outMat.uniforms.uTexel!.value as THREE.Vector2).set(s / w, s / h)
  }

  private draw(renderer: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m
    renderer.setRenderTarget(to)
    this.quad.render(renderer)
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
    const { camera } = this
    renderer.setRenderTarget(this.target)
    renderer.clear()
    renderer.render(this.scene, camera)
    this.unproject.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    this.beamMat.uniforms.uStrength!.value = this.plain ? 0 : this.shafts
    this.beamMat.uniforms.uHaze!.value = this.plain ? 0 : LAMP_HAZE
    // A plain picture still needs one (dark) beam image to read from.
    if (!this.plain || this.beamStale) this.draw(renderer, this.beamMat, this.beam)
    this.beamStale = false
    if (this.soft && !this.plain) {
      this.softMat.uniforms.uFocus!.value = this.focus
      this.draw(renderer, this.softMat, this.soft)
    }
    this.draw(renderer, this.outMat, this.renderToScreen ? null : writeBuffer)
  }

  override dispose(): void {
    this.target.depthTexture?.dispose()
    for (const t of [this.target, this.beam, this.soft, this.beamMat, this.softMat, this.outMat, this.quad]) t?.dispose()
  }
}
