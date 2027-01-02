/** Materials for everything that grows or lies on the seabed. */
import * as THREE from "three"

import type { GroundSpec } from "@/fish/env/schema"
import { patchWater, type WaterUniforms } from "./water"

const SWAY = /* glsl */ `
  {
    vFx = fx;
    #ifdef USE_INSTANCING
      // Fresh props rise out of the sand one after another.
      float late = fract(instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.61) * 0.5;
      transformed *= smoothstep(late, late + 0.5, uGrow);
    #endif
    if (fx.y > 0.0) {
      vec3 root = vec3(0.0);
      #ifdef USE_INSTANCING
        root = instanceMatrix[3].xyz;
      #endif
      float t = uTime * 0.7 + root.x * 0.13 + root.z * 0.17;
      float bend = fx.y;
      transformed.x += bend * (sin(t + position.y * 0.22) * 0.6 + 0.35 * sin(t * 1.7 + position.z * 0.5));
      transformed.z += bend * (cos(t * 0.83 + position.y * 0.19) * 0.5 + 0.2 * sin(t * 2.1 + position.x * 0.6));
    }
    #ifdef USE_INSTANCING
      vLocal = (instanceMatrix * vec4(position, 0.0)).xyz;
      vTint = aTint;
    #else
      vLocal = position;
      vTint = vec3(1.0);
    #endif
  }
`

const HEAD = /* glsl */ `
  attribute vec4 fx;
  varying vec4 vFx;
  varying vec3 vLocal;
  varying vec3 vTint;
  uniform float uGrow;
  #ifdef USE_INSTANCING
    attribute vec3 aTint;
  #endif
`
const FRAG = /* glsl */ `
  varying vec4 vFx;
  varying vec3 vLocal;
  varying vec3 vTint;
  uniform sampler2D uGrain;
  uniform vec2 uGrainScale;
  /** Three planar reads blended by the face they fit: no uvs needed. */
  vec4 grainAt(vec3 p, vec3 n, float s, out vec3 bump) {
    vec3 w = pow(abs(n), vec3(4.0));
    w /= w.x + w.y + w.z;
    vec4 x = texture2D(uGrain, p.zy * s);
    vec4 y = texture2D(uGrain, p.xz * s);
    vec4 z = texture2D(uGrain, p.xy * s);
    // rgb carries slopes (-1..1), alpha the grain height as it is.
    const vec4 k = vec4(2.0, 2.0, 2.0, 1.0);
    const vec4 o = vec4(1.0, 1.0, 1.0, 0.0);
    x = x * k - o; y = y * k - o; z = z * k - o;
    bump = vec3(0.0, x.y, x.x) * w.x + vec3(y.x, 0.0, y.y) * w.y + vec3(z.x, z.y, 0.0) * w.z;
    return x * w.x + y * w.y + z * w.z;
  }
`

/** Shared by reference: the texture arrives after the first frames. */
export interface GrainUniform {
  value: THREE.Texture
}

/** `lamp`: a solid whose tint is the colour of its light, not of its body. */
export type SceneryKind = "solid" | "leaf" | "lamp"

export interface SceneryMaterialOptions {
  grain: GrainUniform
  far?: boolean
  /** 0 not there yet .. 1 full size. */
  grow?: { value: number }
}

export function sceneryMaterial(kind: SceneryKind, water: WaterUniforms, { grain, far, grow }: SceneryMaterialOptions): THREE.MeshStandardMaterial {
  const leaf = kind === "leaf"
  const lamp = kind === "lamp"
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: leaf ? 0.55 : 0.82, metalness: 0, side: leaf ? THREE.DoubleSide : THREE.FrontSide })
  return patchWater(m, water, {
    key: `scenery-${kind}`,
    uniforms: { uGrain: grain, uGrainScale: { value: new THREE.Vector2(0.21, 0.9) }, uGrow: grow ?? { value: 1 } },
    shade: true,
    far,
    open: "mix(0.25, 1.0, vFx.x)",
    vertexHead: HEAD,
    vertexMove: SWAY,
    fragmentHead: FRAG,
    fragmentColor: /* glsl */ `
      ${lamp ? "" : "diffuseColor.rgb *= vTint;"}
      {
        // Things the camera swims through thin out instead of blocking the view.
        float close = smoothstep(2.0, 5.0, length(vWorld - cameraPosition));
        float mesh = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (mesh > close) discard;
      }`,
    fragmentNormal: leaf
      ? ""
      : /* glsl */ `
        {
          vec3 wn = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
          if (!gl_FrontFacing) wn = -wn;
          vec3 b1; vec3 b2;
          float near = 1.0 - smoothstep(14.0, 38.0, length(vViewPosition));
          vec4 g1 = grainAt(vLocal, wn, uGrainScale.x, b1);
          vec4 g2 = grainAt(vLocal, wn, uGrainScale.y, b2);
          normal = normalize(normal + (viewMatrix * vec4(b1 * 0.75 + b2 * 0.6 * near, 0.0)).xyz);
          diffuseColor.rgb *= 0.72 + 0.4 * g1.a + 0.18 * (g2.a - 0.5) * near;
        }`,
    fragmentLight: /* glsl */ `
      reflectedLight.indirectDiffuse *= vFx.x;
      reflectedLight.indirectSpecular *= vFx.x;
      reflectedLight.directDiffuse *= mix(0.45, 1.0, vFx.x);
      {
        vec3 sun = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
        float through = clamp(-dot(normal, sun), 0.0, 1.0) * vFx.w;
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.05, 1.1, 0.7) * uCausticColor * through * 0.8;
        totalEmissiveRadiance += vColor.rgb * vTint * vFx.z * (2.4 + 0.5 * sin(uTime * 0.9 + vWorld.x * 0.4 + vWorld.z * 0.3))${lamp ? " * uLampOn * 1.3" : ""};
      }`,
  })
}

/** Sand, gravel or silt: two tones, growth patches, wind-like ripples, darker slopes. */
export function groundMaterial(g: GroundSpec, water: WaterUniforms, grain: GrainUniform, far = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 })
  Object.assign(m, { defines: { STANDARD: "", USE_UV: "" } })
  const color = (hex: string) => ({ value: new THREE.Color(hex) })
  return patchWater(m, water, {
    key: "ground",
    shade: true,
    far,
    uniforms: {
      uGrain: grain,
      uLow: color(g.low),
      uHigh: color(g.high),
      uSteep: color(g.steep),
      uPatch: color(g.patch),
      uGround: { value: new THREE.Vector3(g.ripple[0], g.ripple[1], g.patchCover) },
    },
    fragmentHead: /* glsl */ `
      uniform sampler2D uGrain;
      uniform vec3 uLow; uniform vec3 uHigh; uniform vec3 uSteep; uniform vec3 uPatch;
      uniform vec3 uGround;
    `,
    fragmentColor: /* glsl */ `
      vec2 gp = vWorld.xz;
      float broad = texture2D(uGrain, gp * 0.011).a;
      float mid = texture2D(uGrain, gp * 0.047 + 0.3).a;
      float fine = texture2D(uGrain, gp * 0.37).a;
      vec3 sand = mix(uLow, uHigh, clamp(broad * 1.5 - 0.35 + (mid - 0.5) * 0.9, 0.0, 1.0)) * (0.78 + 0.44 * fine);
      float cover = 1.0 - uGround.z;
      float growth = smoothstep(cover, cover + 0.16, mid * 0.55 + broad * 0.45 + 0.12 * fine);
      sand = mix(sand, uPatch * (0.7 + 0.6 * fine), growth * 0.85);
      sand = mix(sand, uSteep * (0.6 + 0.8 * mid), smoothstep(0.1, 0.34, vUv.y));
      // The cut face behind the glass shows layers.
      float cut = step(0.5, vUv.x);
      sand = mix(sand, mix(uLow, uHigh, 0.5 + 0.5 * sin(vWorld.y * 5.0 + mid * 4.0)) * (0.6 + 0.5 * fine), cut);
      diffuseColor.rgb = sand;`,
    fragmentNormal: /* glsl */ `
      {
        float near = 1.0 - smoothstep(30.0, 70.0, length(vViewPosition));
        vec3 grainN = texture2D(uGrain, gp * 0.37).xyz * 2.0 - 1.0;
        vec3 lumps = texture2D(uGrain, gp * 0.047 + 0.3).xyz * 2.0 - 1.0;
        // Ripples bend around the lumps, and fade on slopes.
        float phase = (gp.x * 0.35 + gp.y) * uGround.x + broad * 16.0 + mid * 5.0;
        float crest = cos(phase) * uGround.y * near * (1.0 - growth) * (1.0 - smoothstep(0.05, 0.25, vUv.y));
        vec3 bump = vec3(grainN.x * 0.55 * near + lumps.x * 0.7 + crest * 0.35, 0.0, grainN.y * 0.55 * near + lumps.y * 0.7 + crest) * (1.0 - cut);
        normal = normalize(normal + (viewMatrix * vec4(bump, 0.0)).xyz);
      }`,
  })
}
