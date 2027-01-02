/**
 * The water every material in the tank is seen through. One set of shared
 * uniforms and one shader patch give each surface the same three things:
 *
 *  - absorption: `I = I0 * exp(-sigma * d)` per colour channel, so red dies
 *    first, and what is lost comes back as the water's own glow in that
 *    direction. The backdrop dome draws the same function, which is why far
 *    terrain melts into it without an edge;
 *  - depth tint: sunlight that reaches the seabed has already lost its red;
 *  - caustics: a generated tileable texture sampled twice and combined with
 *    min(), added as real sunlight (so albedo and shadows apply).
 *
 * Uniforms are shared by reference: swapping the environment or the time of
 * day only writes values, no material is recompiled.
 */
import * as THREE from "three"

import { FLOOR_Y, TANK_HALF_D, TANK_HALF_W, WATER_Y } from "@/blocks/fishTankLayout"

export interface WaterUniforms {
  uTime: { value: number }
  /** Absolute extinction per unit, RGB. */
  uSigma: { value: THREE.Vector3 }
  uWaterDeep: { value: THREE.Color }
  uWaterMid: { value: THREE.Color }
  uWaterTop: { value: THREE.Color }
  uSunDir: { value: THREE.Vector3 }
  uSunGlow: { value: THREE.Color }
  /** Share of each colour left at the bottom of the tank. */
  uDepthTint: { value: THREE.Color }
  uCausticMap: { value: THREE.Texture | null }
  uCausticColor: { value: THREE.Color }
  /** [strength, tile size in units, speed] */
  uCaustic: { value: THREE.Vector3 }
  /** 0 looking at the tank from the room .. 1 inside endless water. */
  uOpen: { value: number }
  /** The room around the glass, ceiling and floor. */
  uRoomTop: { value: THREE.Color }
  uRoomLow: { value: THREE.Color }
  /** Soft shadows the big fish drop on the ground: xyz and radius. */
  uShade: { value: THREE.Vector4[] }
  /** Lamps on the seabed: xyz and reach, their colours, and how far they are turned up (0 off). */
  uLamp: { value: THREE.Vector4[] }
  uLampColor: { value: THREE.Color[] }
  uLampOn: { value: number }
}

/** Shadow casters tracked by `uShade`. */
export const MAX_SHADES = 8
/** Lamps that may light the scene at once; every lit pixel looks at each of them. */
export const MAX_LAMPS = 8

export function createWaterUniforms(): WaterUniforms {
  return {
    uTime: { value: 0 },
    uSigma: { value: new THREE.Vector3(0.02, 0.01, 0.007) },
    uWaterDeep: { value: new THREE.Color() },
    uWaterMid: { value: new THREE.Color() },
    uWaterTop: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0.3, 0.9, 0.2).normalize() },
    uSunGlow: { value: new THREE.Color() },
    uDepthTint: { value: new THREE.Color(1, 1, 1) },
    uCausticMap: { value: null },
    uCausticColor: { value: new THREE.Color(1, 1, 1) },
    uCaustic: { value: new THREE.Vector3(1, 14, 1) },
    uOpen: { value: 0 },
    uRoomTop: { value: new THREE.Color(0.02, 0.03, 0.05) },
    uRoomLow: { value: new THREE.Color(0.01, 0.012, 0.02) },
    uShade: { value: Array.from({ length: MAX_SHADES }, () => new THREE.Vector4(0, 999, 0, 0)) },
    uLamp: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4()) },
    uLampColor: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Color()) },
    uLampOn: { value: 0 },
  }
}

/** The shared uniforms and the distance through water; enough for a vertex shader. */
export const WATER_PATH_GLSL = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSigma;
  uniform vec3 uWaterDeep;
  uniform vec3 uWaterMid;
  uniform vec3 uWaterTop;
  uniform vec3 uSunDir;
  uniform vec3 uSunGlow;
  uniform vec3 uDepthTint;
  uniform sampler2D uCausticMap;
  uniform vec3 uCausticColor;
  uniform vec3 uCaustic;
  uniform float uOpen;
  uniform vec3 uRoomTop;
  uniform vec3 uRoomLow;
  uniform vec4 uShade[${MAX_SHADES}];
  uniform vec4 uLamp[${MAX_LAMPS}];
  uniform vec3 uLampColor[${MAX_LAMPS}];
  uniform float uLampOn;

  /** Length of water between the eye and a point: only the box while the room is around it. */
  float waterPath(vec3 d, float l) {
    vec3 lo = (vec3(-${TANK_HALF_W.toFixed(1)}, ${(FLOOR_Y - 3).toFixed(1)}, -${TANK_HALF_D.toFixed(1)}) - cameraPosition) / d;
    vec3 hi = (vec3(${TANK_HALF_W.toFixed(1)}, ${WATER_Y.toFixed(1)}, ${TANK_HALF_D.toFixed(1)}) - cameraPosition) / d;
    vec3 a = min(lo, hi);
    vec3 b = max(lo, hi);
    float enter = max(max(max(a.x, a.y), a.z), 0.0);
    float leave = min(min(min(b.x, b.y), b.z), l);
    return mix(max(leave - enter, 0.0), l, uOpen);
  }
`

export const WATER_GLSL = /* glsl */ `
  ${WATER_PATH_GLSL}
  /** Colour of endless water in direction d. */
  vec3 waterGlow(vec3 d) {
    vec3 c = mix(uWaterDeep, uWaterMid, smoothstep(-0.75, 0.06, d.y));
    c = mix(c, uWaterTop, smoothstep(-0.02, 0.85, d.y));
    float s = max(dot(d, uSunDir), 0.0);
    return c + uSunGlow * (pow(s, 5.0) * 0.35 + pow(s, 40.0) * 0.65);
  }
  vec3 throughWater(vec3 rgb, vec3 world) {
    vec3 d = world - cameraPosition;
    float l = length(d);
    d /= max(l, 1e-4);
    vec3 t = exp(-uSigma * waterPath(d, l));
    return rgb * t + waterGlow(d) * (1.0 - t);
  }
  /** The room, out of focus: the wall lit by the tank, and a string of small lamps. */
  vec3 roomAt(vec3 d) {
    vec3 c = mix(uRoomLow, uRoomTop, smoothstep(-0.5, 0.75, d.y));
    float back = smoothstep(0.1, -0.7, d.z);
    c += uWaterTop * 0.085 * back * exp(-pow((d.y + 0.12) * 2.6, 2.0)) * (1.0 - 0.6 * abs(d.x));
    float x = d.x / max(-d.z, 0.15);
    float k = clamp(floor(x * 5.0 + 0.5), -7.0, 7.0);
    float sag = k * 0.2 + 0.1;
    float y = d.y / max(-d.z, 0.15);
    float line = 0.36 - 0.13 * cos(sag * 4.2) + 0.03 * sin(k * 2.3);
    float r = length(vec2(x - k * 0.2, y - line));
    float bulb = smoothstep(0.026, 0.019, r) * (0.6 + 0.4 * smoothstep(0.01, 0.024, r)) + 0.3 * exp(-r * r * 420.0) * smoothstep(0.1, 0.05, r);
    c += vec3(1.0, 0.62, 0.28) * bulb * step(d.z, -0.15) * (0.5 + 0.22 * sin(k * 5.1 + uTime * 0.6));
    return c;
  }
  /** What lies behind everything: open water, or the room seen past (and through) the tank. */
  vec3 backdropAt(vec3 d) {
    vec3 room = roomAt(d);
    vec3 t = exp(-uSigma * waterPath(d, 400.0) * (1.0 - uOpen));
    return mix(room * t + waterGlow(d) * (1.0 - t), waterGlow(d), uOpen);
  }
  /** Sunlight left after the big fish overhead. */
  float fishShade(vec3 world) {
    float s = 1.0;
    for (int i = 0; i < ${MAX_SHADES}; i++) {
      vec3 v = uShade[i].xyz - world;
      float t = dot(v, uSunDir);
      if (t <= 0.0 || uShade[i].w <= 0.0) continue;
      float r = uShade[i].w * (1.0 + t * 0.04);
      s *= 1.0 - 0.6 * smoothstep(r, r * 0.25, length(v - uSunDir * t)) / (1.0 + t * 0.05);
    }
    return s;
  }
  /** A lamp breathes a little, each in its own time. */
  float lampPulse(int i) { return 1.0 + 0.1 * sin(uTime * 0.9 + float(i) * 2.1) + 0.04 * sin(uTime * 2.7 + float(i) * 4.3); }
  /** Light of the seabed lamps on a surface facing n. */
  vec3 lampLight(vec3 world, vec3 n) {
    vec3 sum = vec3(0.0);
    if (uLampOn <= 0.0) return sum;
    for (int i = 0; i < ${MAX_LAMPS}; i++) {
      float reach = uLamp[i].w;
      if (reach <= 0.0) break;
      vec3 v = uLamp[i].xyz - world;
      float d2 = dot(v, v);
      if (d2 >= reach * reach) continue;
      float d = sqrt(d2);
      float edge = 1.0 - d2 / (reach * reach);
      // Water scatters light around corners, so faces turned away still get some.
      float facing = clamp(dot(n, v / max(d, 1e-3)) * 0.7 + 0.3, 0.0, 1.0);
      sum += uLampColor[i] * (facing * edge * edge * lampPulse(i) / (1.0 + d2 * 0.035)) * exp(-uSigma * d);
    }
    return sum * uLampOn;
  }
  /** Lit water around the lamps, seen along a ray: the in-scattering integral has a closed form. */
  vec3 lampHaze(vec3 eye, vec3 d, float l) {
    vec3 sum = vec3(0.0);
    if (uLampOn <= 0.0) return sum;
    for (int i = 0; i < ${MAX_LAMPS}; i++) {
      float reach = uLamp[i].w;
      if (reach <= 0.0) break;
      vec3 q = eye - uLamp[i].xyz;
      float b = dot(d, q);
      float side = max(dot(q, q) - b * b, 0.0);
      float edge = 1.0 - side / (reach * reach);
      if (edge <= 0.0) continue;
      float s = inversesqrt(side + 0.5);
      float lit = s * (atan((l + b) * s) - atan(b * s));
      sum += uLampColor[i] * (lit * edge * edge * lampPulse(i)) * exp(-uSigma * max(-b, 0.0));
    }
    return sum * uLampOn;
  }
  float depth01(float y) { return clamp((${WATER_Y.toFixed(1)} - y) / 42.0, 0.0, 1.0); }
  vec3 sunTint(float y) { return mix(vec3(1.0), uDepthTint, depth01(y)); }
  /** Refracted light lines, projected along the sun. */
  float caustics(vec3 world) {
    float above = (${WATER_Y.toFixed(1)} - world.y);
    if (above < 0.0 || uCaustic.x <= 0.0) return 0.0;
    vec2 p = (world.xz + uSunDir.xz / max(uSunDir.y, 0.2) * above) / uCaustic.y;
    float t = uTime * uCaustic.z;
    // Focus sharpens with depth near the surface, then stays.
    float bias = 2.0 * exp(-above * 0.25);
    float a = texture2D(uCausticMap, p + t * vec2(0.021, 0.013), bias).r;
    float b = texture2D(uCausticMap, mat2(0.8, 0.6, -0.6, 0.8) * p * 0.83 - t * vec2(0.017, 0.019), bias).r;
    return min(a, b) * 5.0 * uCaustic.x;
  }
`

/** Bind the shared uniforms to a hand-written ShaderMaterial. */
export function waterUniforms(water: WaterUniforms): Record<string, THREE.IUniform> {
  return { ...water }
}

export interface PatchOptions {
  /** Unique text for the program cache; same key = same shader text. */
  key: string
  uniforms?: Record<string, THREE.IUniform>
  /** Extra GLSL before main() and at fixed points inside it. */
  vertexHead?: string
  /** Runs after begin_vertex; may change `transformed`. */
  vertexMove?: string
  fragmentHead?: string
  /** After colour is known, before lighting. May change diffuseColor. */
  fragmentColor?: string
  /** After normal maps; may change `normal` (view space). */
  fragmentNormal?: string
  /** After roughness is known. */
  fragmentRoughness?: string
  /** After lights; may change reflectedLight and totalEmissiveRadiance. */
  fragmentLight?: string
  caustics?: boolean
  /** GLSL for how open a point is to lamp light, 0..1. */
  open?: string
  /** Receives the soft shadows of the big fish. */
  shade?: boolean
  /** Beyond the glass: melts into the backdrop until the water opens up. */
  far?: boolean
}

const LIT_POINTS: ReadonlyArray<[string, keyof PatchOptions]> = [
  ["#include <color_fragment>", "fragmentColor"],
  ["#include <normal_fragment_maps>", "fragmentNormal"],
  ["#include <roughnessmap_fragment>", "fragmentRoughness"],
  ["#include <lights_fragment_end>", "fragmentLight"],
]

/** Put a material under water; every scene material goes through here. */
export function patchWater<T extends THREE.Material>(material: T, water: WaterUniforms, o: PatchOptions): T {
  const lit = (material as unknown as THREE.MeshStandardMaterial).isMeshStandardMaterial === true
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, waterUniforms(water), o.uniforms)
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWorld;\nuniform float uTime;\n${o.vertexHead ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${o.vertexMove ?? ""}`)
      .replace(
        "#include <project_vertex>",
        `{
          vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          vWorld = (modelMatrix * wp).xyz;
        }
        #include <project_vertex>`,
      )
    let f = shader.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vWorld;\n${WATER_GLSL}\n${o.fragmentHead ?? ""}`)
    for (const [point, field] of LIT_POINTS) f = f.replace(point, `${point}\n${(o[field] as string | undefined) ?? ""}`)
    if (lit && o.caustics !== false) {
      f = f.replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
        {
          vec3 up = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
          float facing = clamp(dot(normal, up) * 0.75 + 0.25, 0.0, 1.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * uCausticColor * caustics(vWorld) * facing;
          ${o.shade ? "reflectedLight.directDiffuse *= fishShade(vWorld);" : ""}
          vec3 tint = sunTint(vWorld.y);
          reflectedLight.directDiffuse *= tint;
          reflectedLight.indirectDiffuse *= tint;
          reflectedLight.directDiffuse += diffuseColor.rgb * lampLight(vWorld, inverseTransformDirection(normal, viewMatrix)) * (${o.open ?? "1.0"});
        }`,
      )
    }
    shader.fragmentShader = f.replace("#include <fog_fragment>", `gl_FragColor.rgb = throughWater(gl_FragColor.rgb, vWorld);
      ${o.far ? "gl_FragColor.rgb = mix(backdropAt(normalize(vWorld - cameraPosition)), gl_FragColor.rgb, uOpen);" : ""}`)
  }
  material.customProgramCacheKey = () => `water|${o.key}|${o.caustics !== false}|${o.shade === true}|${o.far === true}`
  return material
}
