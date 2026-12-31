/**
 * One swimming shader for every creature. The mesh carries weights (`move`:
 * spine, wing, flutter, pulse) and this turns them into tail beats, wing
 * strokes, fin ripples and bell pulses. Heroes get uniforms, schools get the
 * same values per instance.
 */
import * as THREE from "three"

import type { SkinData } from "@/fish/gen/creatures/skin"
import type { CreatureSpec } from "@/fish/gen/schemas"
import { patchWater, type WaterUniforms } from "./water"

export interface SwimUniforms {
  /** [phase, tail amplitude, wave count, stiff share] */
  uSwim: { value: THREE.Vector4 }
  /** [turn bend, wing stroke, length, 1 / half span] */
  uBody: { value: THREE.Vector4 }
  /** Focus dimming 0..1 and rim highlight 0..1. */
  uLook: { value: THREE.Vector2 }
}

const SWIM_GLSL = /* glsl */ `
  attribute vec4 move;
  attribute vec4 fx;
  varying vec4 vFx;
  uniform vec4 uSwim;
  uniform vec4 uBody;
  #ifdef USE_INSTANCING
    /** [phase offset, tempo, turn bend, tone] */
    attribute vec4 aFish;
    varying float vTone;
  #endif
  float swimPhase() {
    #ifdef USE_INSTANCING
      return uSwim.x * aFish.y + aFish.x;
    #else
      return uSwim.x;
    #endif
  }
  float swimBend() {
    #ifdef USE_INSTANCING
      return aFish.z;
    #else
      return uBody.x;
    #endif
  }
  /** Sideways offset of the spine at t (0 nose, 1 tail base), in body lengths. */
  float spineAt(float t) {
    float env = mix(0.1, 1.0, smoothstep(uSwim.w, 1.25, t));
    float turn = swimBend() * (t - 0.35) * (t - 0.35) * sign(t - 0.35);
    return uSwim.y * env * sin(swimPhase() - t * uSwim.z * 6.2831) + turn;
  }
  float strokeAt(float w, float t) {
    return uBody.y * w * (sin(swimPhase() - w * 1.15 - t * 0.6) + 0.12);
  }
`
const SWIM_NORMAL = /* glsl */ `
  {
    float slope = (spineAt(move.x + 0.02) - spineAt(move.x - 0.02)) / 0.04;
    objectNormal.z += slope * objectNormal.x;
    float w = move.y;
    float dw = (strokeAt(w + 0.02, move.x) - strokeAt(w - 0.02, move.x)) / 0.04;
    objectNormal.x -= dw * uBody.w * uBody.z * sign(position.x) * objectNormal.y;
    objectNormal = normalize(objectNormal);
  }
`
const SWIM_MOVE = /* glsl */ `
  {
    float ph = swimPhase();
    float len = uBody.z;
    transformed.x += spineAt(move.x) * len;
    transformed.y += strokeAt(move.y, move.x) * len;
    transformed.z -= move.y * uBody.y * cos(ph - move.y) * len * 0.35;
    transformed.x += move.z * sin(ph * 1.3 + move.x * 9.0 + position.y * 2.0) * 0.018 * len;
    float pulse = pow(0.5 + 0.5 * sin(ph), 1.6);
    transformed.xz *= 1.0 - move.w * pulse * 0.24;
    transformed.y += (move.w * pulse * 0.1 - 0.05 * pulse) * len;
    vFx = fx;
    #ifdef USE_INSTANCING
      vTone = aFish.w;
    #endif
  }
`

const FRAG_HEAD = /* glsl */ `
  varying vec4 vFx;
  uniform vec2 uLook;
  uniform float uGlow;
  #ifdef USE_INSTANCING
    varying float vTone;
  #endif
`

function skinTexture(skin: SkinData, anisotropy: number): THREE.DataTexture {
  const t = new THREE.DataTexture(skin.rgba, skin.width, skin.height, THREE.RGBAFormat)
  t.colorSpace = THREE.SRGBColorSpace
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = anisotropy
  t.needsUpdate = true
  return t
}

export interface CreatureTextures {
  skin: THREE.DataTexture
  /** Shared scale normals, repeated along the body. */
  scales: THREE.Texture
}

export function creatureTextures(skin: SkinData, scales: THREE.Texture, anisotropy: number): CreatureTextures {
  return { skin: skinTexture(skin, anisotropy), scales }
}

export function swimUniforms(spec: CreatureSpec, halfSpan: number): SwimUniforms {
  const m = spec.motion
  const stroke = spec.plan === "ray" ? 0.2 : spec.plan === "turtle" ? 0.17 : 0.12
  return {
    uSwim: { value: new THREE.Vector4(0, m.amp, m.waves, m.stiff) },
    uBody: { value: new THREE.Vector4(0, stroke, spec.length, 1 / Math.max(0.2, halfSpan)) },
    uLook: { value: new THREE.Vector2(0, 0) },
  }
}

/** Skin: painted map, scale relief, wet eye, rim light on focus. */
export function bodyMaterial(spec: CreatureSpec, tex: CreatureTextures, swim: SwimUniforms, water: WaterUniforms, school = false): THREE.MeshStandardMaterial {
  const { gloss, scales, glow } = spec.skin
  const m = new THREE.MeshStandardMaterial({
    map: tex.skin,
    vertexColors: true,
    normalMap: tex.scales,
    normalScale: new THREE.Vector2(scales * 0.4, scales * 0.4),
    roughness: 0.78 - gloss * 0.45,
    metalness: gloss > 0.85 ? 0.35 : 0.04,
    side: school ? THREE.DoubleSide : THREE.FrontSide,
    transparent: !school,
  })
  return patchWater(m, water, {
    key: `creature-body|${school}`,
    uniforms: { ...swim, uGlow: { value: glow } } as unknown as Record<string, THREE.IUniform>,
    vertexHead: SWIM_GLSL,
    vertexNormal: SWIM_NORMAL,
    vertexMove: SWIM_MOVE,
    fragmentHead: FRAG_HEAD,
    // School meshes carry their fins in the same buffer with uv.x < -1.
    fragmentColor: school
      ? /* glsl */ `
        if (vMapUv.x < -1.0) {
          float ray = abs(fract(vMapUv.x) - 0.5) * 2.0;
          diffuseColor.rgb = vColor.rgb * (0.75 + 0.35 * ray);
        }
        #ifdef USE_INSTANCING
          diffuseColor.rgb *= vTone;
        #endif`
      : "",
    fragmentRoughness: "roughnessFactor = mix(roughnessFactor, 0.05, vFx.w * step(-1.0, vMapUv.x));",
    fragmentLight: /* glsl */ `
      reflectedLight.indirectDiffuse *= mix(0.35, 1.0, vFx.x);
      reflectedLight.directDiffuse *= mix(0.65, 1.0, vFx.x);
      {
        float lum = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b);
        totalEmissiveRadiance += diffuseColor.rgb * uGlow * smoothstep(0.25, 0.9, lum) * 2.2;
        totalEmissiveRadiance += vColor.rgb * vFx.z * 3.5;
        float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += uWaterTop * rim * (0.12 + uLook.y * 1.2);
      }`,
  })
}

/** Fins and jelly tissue: see-through, two-sided, with bony rays. */
export function finMaterial(spec: CreatureSpec, swim: SwimUniforms, water: WaterUniforms): THREE.MeshStandardMaterial {
  const jelly = spec.plan === "jelly"
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: jelly ? 0.15 : 0.4,
    metalness: 0,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: !jelly,
  })
  Object.assign(m, { defines: { STANDARD: "", USE_UV: "" } })
  return patchWater(m, water, {
    key: `creature-fin|${jelly}`,
    uniforms: { ...swim, uGlow: { value: spec.skin.glow } } as unknown as Record<string, THREE.IUniform>,
    vertexHead: SWIM_GLSL,
    vertexNormal: SWIM_NORMAL,
    vertexMove: SWIM_MOVE,
    fragmentHead: FRAG_HEAD,
    fragmentColor: jelly
      ? "diffuseColor.a *= 1.0 - vFx.w;"
      : /* glsl */ `
        {
          float d = abs(fract(vUv.x) - 0.5);
          float w = fwidth(vUv.x);
          float ray = smoothstep(0.2 + w, 0.08, d) * (1.0 - smoothstep(0.35, 0.8, w));
          float clear = vFx.w;
          diffuseColor.a *= mix(1.0, mix(0.42, 0.92, ray), clear) * mix(1.0, 0.8, clear * smoothstep(0.6, 1.0, vUv.y));
          diffuseColor.rgb *= mix(1.0, mix(1.12, 0.72, ray), 0.12 + 0.7 * clear);
        }`,
    fragmentLight: /* glsl */ `
      reflectedLight.indirectDiffuse *= mix(0.45, 1.0, vFx.x);
      {
        // Thin tissue glows when light comes from behind.
        vec3 sun = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
        float back = pow(clamp(dot(-sun, normalize(vViewPosition)) * -0.5 + 0.5, 0.0, 1.0), 2.0);
        totalEmissiveRadiance += diffuseColor.rgb * uSunGlow * back * vFx.w * 0.35;
        totalEmissiveRadiance += vColor.rgb * vFx.z * ${jelly ? "0.9" : "2.0"};
        float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);
        ${jelly ? "diffuseColor.a = clamp(diffuseColor.a + rim * 0.45, 0.0, 1.0);" : ""}
        totalEmissiveRadiance += mix(uWaterTop, vColor.rgb, 0.5) * rim * (${jelly ? "0.35" : "0.08"} + uLook.y);
      }`,
  })
}
