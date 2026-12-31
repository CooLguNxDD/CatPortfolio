/** Drifting specks and bubble columns, moved entirely in the vertex shader. */
import * as THREE from "three"

import { FLOOR_Y, TANK_HALF_D, TANK_HALF_W, TANK_HEIGHT } from "@/blocks/fishTankLayout"
import type { TankEnvironment } from "@/fish/env/schema"
import { Rng } from "@/fish/gen/field"
import { WATER_GLSL, waterUniforms, type WaterUniforms } from "./water"

export function createParticles(env: TankEnvironment, tier: 0 | 1, water: WaterUniforms, pixelRatio: { value: number }): THREE.Points {
  const rng = new Rng(4242)
  const { snow, snowSize, bubbles, vents, color, glow } = env.particles
  const n = snow[tier] + bubbles[tier]
  const pos = new Float32Array(n * 3)
  /** [seed, size, rise speed, 1 = bubble] */
  const info = new Float32Array(n * 4)
  const spots = Array.from({ length: vents }, () => [rng.range(-0.85, 0.85) * TANK_HALF_W, rng.range(-0.85, 0.6) * TANK_HALF_D] as const)
  for (let i = 0; i < n; i++) {
    const bubble = i >= snow[tier]
    const [vx, vz] = spots[i % Math.max(1, spots.length)] ?? [0, 0]
    pos.set(
      bubble
        ? [vx + rng.range(-0.8, 0.8), rng.unit() * TANK_HEIGHT, vz + rng.range(-0.8, 0.8)]
        : [rng.range(-1.05, 1.05) * TANK_HALF_W, rng.unit() * TANK_HEIGHT, rng.range(-1.1, 1.1) * TANK_HALF_D],
      i * 3,
    )
    info.set([rng.unit(), bubble ? rng.range(0.1, 0.36) : snowSize * rng.range(0.5, 1.5), bubble ? rng.range(3, 5.5) : rng.range(-0.35, 0.12), bubble ? 1 : 0], i * 4)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3))
  g.setAttribute("info", new THREE.BufferAttribute(info, 4))
  const m = new THREE.ShaderMaterial({
    uniforms: { ...waterUniforms(water), uColor: { value: new THREE.Color(color) }, uGlow: { value: glow }, uPixel: pixelRatio },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 info;
      uniform float uTime; uniform float uPixel;
      varying vec3 vWorld; varying vec2 vKind; varying float vSoft;
      void main() {
        vec3 p = position;
        float s = info.x * 6.2831;
        p.y = mod(p.y + uTime * info.z, ${TANK_HEIGHT.toFixed(1)});
        float climb = p.y / ${TANK_HEIGHT.toFixed(1)};
        float sway = mix(1.4, 0.25 + climb * 0.9, info.w);
        p.x += sin(uTime * mix(0.12, 2.2, info.w) + s + p.y * 0.4) * sway;
        p.z += cos(uTime * mix(0.1, 1.9, info.w) + s * 1.7 + p.y * 0.3) * sway;
        p.y += ${FLOOR_Y.toFixed(1)};
        vWorld = p;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float px = projectionMatrix[1][1] * uPixel * info.y * mix(1.0, 0.6 + climb * 0.7, info.w) / max(0.5, -mv.z);
        gl_PointSize = clamp(px, 1.0, 64.0);
        // Too close to the lens: fade instead of covering the view.
        vSoft = smoothstep(1.5, 5.0, -mv.z) * min(1.0, px);
        vKind = vec2(info.w, info.x);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld; varying vec2 vKind; varying float vSoft;
      uniform vec3 uColor; uniform float uGlow;
      ${WATER_GLSL}
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r = dot(q, q);
        if (r > 1.0) discard;
        // Bubble: bright rim, dark middle, a glint. Speck: a soft dot.
        float rim = smoothstep(0.35, 0.95, r) * smoothstep(1.0, 0.92, r);
        float glint = smoothstep(0.16, 0.0, dot(q - vec2(-0.35, -0.4), q - vec2(-0.35, -0.4)));
        float lit = 0.35 + caustics(vWorld) * 0.8;
        vec3 bubble = uWaterTop * rim * 1.1 + vec3(1.0) * glint;
        vec3 speck = uColor * (lit * 0.55 + uGlow * 2.6 * step(0.55, fract(vKind.y * 7.0)));
        float a = mix((1.0 - r) * (1.0 - r) * 0.5, clamp(rim * 0.65 + glint + 0.05, 0.0, 1.0), vKind.x);
        gl_FragColor = vec4(throughWater(mix(speck, bubble, vKind.x), vWorld), a * vSoft);
      }`,
  })
  const points = new THREE.Points(g, m)
  points.frustumCulled = false
  points.renderOrder = 7
  points.name = "particles"
  return points
}
