/** Glowing balls adrift in the dark water. Moved in the vertex shader; each carries its own halo, so they glow without bloom too. */
import * as THREE from "three"

import { FLOOR_Y, TANK_HALF_D, TANK_HALF_W } from "@/blocks/fishTankLayout"
import type { TankEnvironment } from "@/fish/env/schema"
import { Rng, hexLinear } from "@/fish/gen/field"
import { MAX_SHADES, WATER_PATH_GLSL, waterUniforms, type WaterUniforms } from "./water"

/** They drift between the plants and a little under the surface. */
const LOW = FLOOR_Y + 3
const SPAN = 33
/** Sprite size in ball sizes: the rest is halo. */
const HALO = 6

export function createMotes(env: TankEnvironment, tier: 0 | 1, water: WaterUniforms, pixelRatio: { value: number }): THREE.Points {
  const rng = new Rng(7171)
  const { count, size, colors } = env.motes
  const n = count[tier]
  const pos = new Float32Array(n * 3)
  const tint = new Float32Array(n * 3)
  /** [seed, size, rise speed] */
  const info = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    pos.set([rng.range(-0.95, 0.95) * TANK_HALF_W, rng.unit() * SPAN, rng.range(-0.95, 0.95) * TANK_HALF_D], i * 3)
    tint.set(hexLinear(colors[i % colors.length]!), i * 3)
    // Mostly small ones, a few big.
    info.set([rng.unit(), size[0] + (size[1] - size[0]) * rng.unit() ** 3, rng.range(0.12, 0.5)], i * 3)
  }
  const g = new THREE.BufferGeometry()
  for (const [name, a] of Object.entries({ position: pos, tint, info })) g.setAttribute(name, new THREE.BufferAttribute(a, 3))
  const m = new THREE.ShaderMaterial({
    uniforms: { ...waterUniforms(water), uMotes: { value: 0 }, uPixel: pixelRatio },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 tint;
      attribute vec3 info;
      uniform float uPixel; uniform float uMotes;
      varying vec3 vTint; varying vec2 vCore;
      ${WATER_PATH_GLSL}
      void main() {
        vec3 p = position;
        float s = info.x * 6.2831;
        p.y = mod(p.y + uTime * info.z, ${SPAN.toFixed(1)});
        // Born and gone in the dark, so the loop never shows.
        float life = smoothstep(0.0, 3.0, p.y) * smoothstep(${SPAN.toFixed(1)}, ${(SPAN - 5).toFixed(1)}, p.y);
        p.y += ${LOW.toFixed(1)};
        p.x += sin(uTime * 0.17 + s) * 2.2 + sin(uTime * 0.41 + s * 3.0) * 0.6;
        p.z += cos(uTime * 0.14 + s * 1.7) * 2.2 + cos(uTime * 0.37 + s * 2.3) * 0.6;
        // A fish passing by pushes them aside and makes them flare up.
        float near = 0.0;
        for (int i = 0; i < ${MAX_SHADES}; i++) {
          if (uShade[i].w <= 0.0) continue;
          vec3 v = p - uShade[i].xyz;
          float d = length(v);
          float k = smoothstep(uShade[i].w * 2.5 + 3.0, uShade[i].w * 0.5, d);
          p += v / max(d, 1e-3) * k * 1.6;
          near = max(near, k);
        }
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float px = projectionMatrix[1][1] * uPixel * 0.5 * info.y * ${HALO.toFixed(1)} / max(0.5, -mv.z);
        gl_PointSize = clamp(px, 2.0, 220.0);
        float pulse = 0.72 + 0.28 * sin(uTime * (0.5 + info.x * 0.7) + s * 5.0);
        vec3 ray = p - cameraPosition;
        float l = length(ray);
        // Too close to the lens: fade instead of covering the view.
        float soft = smoothstep(3.0, 9.0, -mv.z) * min(1.0, px / 5.0);
        vTint = tint * exp(-uSigma * 0.7 * waterPath(ray / l, l)) * (pulse * life * soft * uMotes * (1.0 + near * 1.8));
        // The ball in sprite space, and how wide one pixel is there.
        vCore = vec2(1.0 / ${HALO.toFixed(1)}, 2.0 / gl_PointSize);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vTint; varying vec2 vCore;
      void main() {
        float r = length(gl_PointCoord * 2.0 - 1.0);
        if (r > 1.0) discard;
        // A lit ball: bright heart, brighter rim, and light spilling into the water.
        float k = r / vCore.x;
        float ball = smoothstep(vCore.x + vCore.y, vCore.x - vCore.y, r);
        float skin = 0.5 + 0.5 * k * k * k + 1.3 * exp(-k * k * 5.0);
        float fall = 1.0 - r;
        float halo = 0.34 * fall * fall * fall + 0.1 * fall * fall;
        gl_FragColor = vec4(vTint * (ball * skin * 1.5 + halo) + vec3(0.8 * ball * exp(-k * k * 5.0)) * dot(vTint, vec3(0.33)), 1.0);
      }`,
  })
  const points = new THREE.Points(g, m)
  points.frustumCulled = false
  points.renderOrder = 8
  points.name = "motes"
  return points
}
