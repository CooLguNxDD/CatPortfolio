/**
 * The cat that watches the tank: generated body on the joints of
 * `object3D/Cat/mesh/catGiantMesh.ts`, fur drawn as stacked shells, eyes drawn
 * in a shader, standing on its own cat tower behind the glass.
 */
import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

import { WATER_Y } from "@/blocks/fishTankLayout"
import { CAT_SPEC, type CatMeshes } from "@/fish/gen/cat/build"
import type { MeshData } from "@/fish/gen/mesh"
import { buildGiantCatRig, type CatAnimationState, type CatParts } from "@/object3D/Cat/mesh/catGiantMesh"
import { toGeometry } from "./geometry"
import { patchWater, type WaterUniforms } from "./water"

export interface FurOptions {
  /** Stacked layers; 1 is skin only. */
  layers: number
}
/** What stays of the fur on a machine without a real GPU. */
const PLAIN_LAYERS = 4


/** From under water the cat is only a shape above the surface (see shell.ts). */
const ABOVE_WATER = /* glsl */ `
  if (vWorld.y < ${WATER_Y.toFixed(1)} && uOpen > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
`

/** Light thrown back up by the bright water, plus a rim that lifts dark fur off a dark room. */
const WATER_BOUNCE = /* glsl */ `
  {
    vec3 wn = inverseTransformDirection(normal, viewMatrix);
    float up = clamp(0.55 - 0.6 * wn.y, 0.0, 1.0) * smoothstep(34.0, 0.0, vWorld.y - ${WATER_Y.toFixed(1)});
    float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5);
    reflectedLight.indirectDiffuse += (diffuseColor.rgb + 0.012) * mix(uWaterMid * 1.3 + uWaterTop * 0.7, vec3(dot(uWaterTop, vec3(0.6))), 0.45) * up;
    totalEmissiveRadiance += (uWaterTop * 0.16 + uSunGlow * 0.04) * rim * (0.4 + 0.6 * clamp(wn.y + 0.5, 0.0, 1.0));
  }
`

function furMaterial(water: WaterUniforms, layers: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 })
  return patchWater(m, water, {
    key: "cat-fur",
    caustics: false,
    uniforms: { uLayers: layers, uRoot: { value: new THREE.Color(CAT_SPEC.coat.root) } },
    vertexHead: /* glsl */ `
      attribute vec4 fx;
      uniform float uLayers;
      varying vec4 vFx;
      varying float vLayer;
      varying vec3 vBase;
    `,
    vertexMove: /* glsl */ `
      vFx = fx;
      vBase = position;
      vLayer = float(gl_InstanceID) / max(1.0, uLayers - 1.0);
      {
        // Hair leans down and away from the face as it grows.
        vec3 lean = vec3(sin(position.y * 1.7) * 0.12, -0.55, -0.35);
        transformed += (normalize(objectNormal + lean * vLayer) * vLayer) * fx.y;
      }`,
    fragmentHead: /* glsl */ `
      uniform vec3 uRoot;
      varying vec4 vFx;
      varying float vLayer;
      varying vec3 vBase;
      vec3 hash3(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx);
      }
    `,
    fragmentColor: /* glsl */ `
      ${ABOVE_WATER}
      float shade = 1.0;
      if (vLayer > 0.0) {
        vec3 q = vBase * 5.2;
        vec3 h = hash3(floor(q) + 91.7);
        float strand = length(fract(q) - 0.5 - (h - 0.5) * 0.35);
        if (vFx.y < 0.05 || vLayer > 0.35 + 0.65 * h.x || strand > 0.52 * (1.05 - vLayer * 0.8)) discard;
        shade = 0.85 + 0.3 * h.y;
      }
      float covered = smoothstep(0.02, 0.2, vFx.y);
      diffuseColor.rgb = mix(vColor.rgb, mix(uRoot, vColor.rgb * 1.25, vLayer * vLayer) * shade, covered);`,
    fragmentLight: `reflectedLight.indirectDiffuse *= vFx.x;\nreflectedLight.directDiffuse *= vFx.x;\n${WATER_BOUNCE}`,
  })
}

interface EyeUniforms {
  /** [look x, look y, pupil 0..1, lid 0..1] */
  uEye: { value: THREE.Vector4 }
}

function eyeMaterial(water: WaterUniforms, eye: EyeUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0 })
  return patchWater(m, water, {
    key: "cat-eye",
    caustics: false,
    uniforms: { ...eye, uRadius: { value: CAT_SPEC.eye.radius } },
    vertexHead: "varying vec3 vBase;",
    vertexMove: "vBase = position;",
    fragmentHead: /* glsl */ `
      uniform vec4 uEye;
      uniform float uRadius;
      varying vec3 vBase;
      vec3 iris;
      float lidded;
    `,
    fragmentColor: /* glsl */ `
      ${ABOVE_WATER}
      {
        vec2 e = vBase.xy / uRadius;
        vec2 p = e - uEye.xy;
        float r = length(p);
        float a = atan(p.y, p.x);
        float fibre = 0.5 + 0.5 * sin(a * 46.0 + sin(a * 17.0) * 2.0 + r * 9.0);
        vec3 c = mix(vec3(0.72, 0.85, 0.10), vec3(0.20, 0.42, 0.03), smoothstep(0.25, 0.78, r));
        c = mix(c, vec3(0.95, 0.72, 0.08), smoothstep(0.42, 0.2, r) * 0.55);
        c *= 0.72 + 0.4 * fibre * smoothstep(0.15, 0.6, r);
        c *= 1.0 - 0.9 * smoothstep(0.72, 0.86, r);
        float slit = length(vec2(p.x / (uEye.z * 0.62 + 0.02), p.y / (0.6 + uEye.z * 0.08)));
        c *= smoothstep(0.9, 1.06, slit);
        // Almond lids; the upper one drops for a blink.
        float upper = 0.94 - 0.3 * e.x * e.x - uEye.w * 1.7;
        float lower = -0.74 + 0.3 * e.x * e.x;
        lidded = max(smoothstep(upper - 0.04, upper + 0.02, e.y), smoothstep(lower + 0.04, lower - 0.02, e.y));
        iris = c * (1.0 - lidded) * (1.0 - 0.45 * smoothstep(0.1, 0.75, e.y));
        diffuseColor.rgb = mix(c, vec3(0.006), lidded);
      }`,
    fragmentRoughness: "roughnessFactor = mix(roughnessFactor, 0.7, lidded);",
    fragmentLight: /* glsl */ `
      totalEmissiveRadiance += iris * 0.75;
      // The lamp over the tank, mirrored in the wet eye.
      totalEmissiveRadiance += vec3(1.0, 0.98, 0.94) * (1.0 - lidded) * (
        smoothstep(0.972, 0.984, dot(normal, normalize(vec3(-0.34, 0.42, 0.84)))) * 1.6 +
        smoothstep(0.988, 0.996, dot(normal, normalize(vec3(0.3, -0.18, 0.93)))) * 0.5);`,
  })
}

function whiskers(): THREE.BufferGeometry {
  const strands: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const y = 0.2 + i * 0.42
      const from = new THREE.Vector3(side * (1.9 + i * 0.14), y, 9.4)
      const mid = new THREE.Vector3(side * 5.2, y + 0.5 + (i - 1.5) * 0.55, 9.9)
      const end = new THREE.Vector3(side * (8.4 - Math.abs(i - 1.5) * 0.5), y - 0.7 + (i - 1.5) * 1.15, 8.6)
      strands.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, end), 14, 0.035, 4))
    }
    for (let i = 0; i < 2; i++) {
      const from = new THREE.Vector3(side * (2.0 + i * 0.6), 5.9, 8.0)
      const mid = new THREE.Vector3(side * (2.6 + i * 1.0), 8.0, 9.0)
      const end = new THREE.Vector3(side * (3.8 + i * 1.6), 9.4, 8.4)
      strands.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, end), 12, 0.028, 4))
    }
  }
  const all = mergeGeometries(strands)
  for (const s of strands) s.dispose()
  return all
}

/** A carpeted perch on a rope-wound post. */
function tower(): { post: THREE.BufferGeometry; perch: THREE.BufferGeometry } {
  const profile: THREE.Vector2[] = []
  const turns = 74
  for (let i = 0; i <= turns * 6; i++) {
    const t = i / 6
    profile.push(new THREE.Vector2(2.3 + 0.16 * Math.abs(Math.sin(t * Math.PI)), t * 0.55))
  }
  const slab = new THREE.CylinderGeometry(9.5, 9.5, 1.5, 48, 1).translate(0, -23.4, -5)
  const lip = new THREE.TorusGeometry(9.5, 0.75, 12, 48).rotateX(Math.PI / 2).translate(0, -23.4, -5)
  const perch = mergeGeometries([slab, lip])
  slab.dispose()
  lip.dispose()
  return { post: new THREE.LatheGeometry(profile, 28).translate(0, -24 - turns * 0.55, -5), perch }
}

export class TankCat {
  readonly group: THREE.Group
  readonly parts: CatParts
  ready = false
  private readonly eye: EyeUniforms = { uEye: { value: new THREE.Vector4(0, 0, 0.25, 0) } }
  private readonly water: WaterUniforms
  private readonly layers: { value: number }
  private readonly furs: THREE.InstancedMesh[] = []
  private readonly owned: Array<{ dispose(): void }> = []

  constructor(water: WaterUniforms, { layers }: FurOptions) {
    this.water = water
    this.layers = { value: layers }
    const { group, parts } = buildGiantCatRig()
    this.group = group
    group.scale.setScalar(CAT_SPEC.scale.body)
    parts.headPivot.scale.setScalar(CAT_SPEC.scale.head)
    this.parts = parts
    this.owned.push(parts.hitBox.geometry, parts.hitBox.material as THREE.Material)
  }

  private add<T extends THREE.BufferGeometry>(parent: THREE.Object3D, geometry: T, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.raycast = () => {}
    parent.add(mesh)
    this.owned.push(geometry)
    return mesh
  }

  private furry(parent: THREE.Object3D, data: MeshData, material: THREE.Material): THREE.InstancedMesh {
    const geometry = toGeometry(data)
    const mesh = new THREE.InstancedMesh(geometry, material, this.layers.value)
    const still = new THREE.Matrix4()
    for (let i = 0; i < this.layers.value; i++) mesh.setMatrixAt(i, still)
    mesh.computeBoundingSphere()
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 2
    mesh.raycast = () => {}
    parent.add(mesh)
    this.owned.push(geometry, mesh)
    this.furs.push(mesh)
    return mesh
  }

  /** Thinner fur, for good. */
  simplify(): void {
    this.layers.value = Math.min(PLAIN_LAYERS, this.layers.value)
    for (const m of this.furs) m.count = this.layers.value
  }

  attach(meshes: CatMeshes): void {
    const { parts, water, owned } = this
    const fur = furMaterial(water, this.layers)
    const place: Record<string, THREE.Object3D> = {
      head: parts.headPivot,
      earL: parts.earL,
      earR: parts.earR,
      torso: parts.body,
      armR: parts.rig,
      armL: parts.pawActive,
      foreL: parts.pawActiveForearm,
      handL: parts.pawActiveHand,
    }
    for (const [id, parent] of Object.entries(place)) this.furry(parent, meshes[id]!, fur)
    const { radius } = CAT_SPEC.tail
    parts.tailSegments.forEach((bone, i) => {
      const r = radius[0] + ((radius[1] - radius[0]) * i) / (parts.tailSegments.length - 1)
      this.furry(bone, meshes.tail!, fur).scale.set(r, 1, r)
    })

    const eye = eyeMaterial(water, this.eye)
    const ball = new THREE.SphereGeometry(CAT_SPEC.eye.radius, 40, 28)
    for (const socket of [parts.eyeL, parts.eyeR]) this.add(socket, ball, eye)
    const hair = patchWater(new THREE.MeshBasicMaterial({ color: "#d9dde4", transparent: true, opacity: 0.55 }), water, { key: "cat-whisker", caustics: false, fragmentColor: ABOVE_WATER })
    this.add(parts.headPivot, whiskers(), hair)

    const stand = tower()
    const wood = (color: string) =>
      patchWater(new THREE.MeshStandardMaterial({ color, roughness: 0.95 }), water, { key: "cat-tower", caustics: false, fragmentColor: ABOVE_WATER, fragmentLight: WATER_BOUNCE })
    const rope = wood("#8a7350")
    const carpet = wood("#4a4656")
    this.add(this.group, stand.post, rope)
    this.add(this.group, stand.perch, carpet)
    owned.push(fur, eye, hair, rope, carpet)
    this.ready = true
  }

  /** Copy what the animation decided into the eye shader. */
  update(state: CatAnimationState): void {
    this.eye.uEye.value.set(state.lookX, -state.lookY, state.pupilDilation, state.lid)
  }

  dispose(): void {
    for (const o of this.owned) o.dispose()
  }
}
