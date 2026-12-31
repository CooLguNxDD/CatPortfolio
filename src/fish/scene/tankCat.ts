/**
 * The cat that watches the tank: generated body on the joints of
 * `object3D/Cat/mesh/catGiantMesh.ts`, flat facets, eyes drawn
 * in a shader, standing on its own cat tower behind the glass.
 */
import * as THREE from "three"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js"

import { WATER_Y } from "@/blocks/fishTankLayout"
import { CAT_SPEC, type CatMeshes } from "@/fish/gen/cat/build"
import { buildGiantCatRig, type CatAnimationState, type CatParts } from "@/object3D/Cat/mesh/catGiantMesh"
import { toGeometry } from "./geometry"
import { patchWater, type WaterUniforms } from "./water"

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

function coatMaterial(water: WaterUniforms): THREE.MeshStandardMaterial {
  // Two-sided: the ears are thin sheets.
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0, side: THREE.DoubleSide })
  return patchWater(m, water, {
    key: "cat-coat",
    caustics: false,
    vertexHead: "attribute vec4 fx; varying vec4 vFx;",
    vertexMove: "vFx = fx;",
    fragmentHead: "varying vec4 vFx;",
    fragmentColor: ABOVE_WATER,
    fragmentLight: `reflectedLight.indirectDiffuse *= vFx.x;\nreflectedLight.directDiffuse *= vFx.x;\n${WATER_BOUNCE}`,
  })
}

interface EyeUniforms {
  /** [look x, look y, pupil 0..1, lid 0..1] */
  uEye: { value: THREE.Vector4 }
}

/** Drawn like a sticker: white ball, lime ring, big round pupil, two glints. */
function eyeMaterial(water: WaterUniforms, eye: EyeUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0 })
  return patchWater(m, water, {
    key: "cat-eye",
    caustics: false,
    uniforms: { ...eye, uRadius: { value: CAT_SPEC.eye.radius }, uCoat: { value: new THREE.Color(CAT_SPEC.coat) } },
    vertexHead: "varying vec3 vBase;",
    vertexMove: "vBase = position;",
    fragmentHead: /* glsl */ `
      uniform vec4 uEye;
      uniform float uRadius;
      uniform vec3 uCoat;
      varying vec3 vBase;
      vec3 lit;
      float disc(vec2 p, float r) { float d = length(p); float w = fwidth(d) + 0.004; return smoothstep(r + w, r - w, d); }
    `,
    fragmentColor: /* glsl */ `
      ${ABOVE_WATER}
      {
        vec2 e = vBase.xy / uRadius;
        vec2 p = e - uEye.xy;
        vec3 c = vec3(0.80, 0.85, 0.82);
        c = mix(c, vec3(0.42, 0.56, 0.03), disc(p, 0.74));
        c = mix(c, vec3(0.62, 0.74, 0.05), disc(p, 0.68));
        c = mix(c, vec3(0.004, 0.006, 0.006), disc(p * vec2(1.0 + (1.0 - uEye.z) * 0.45, 1.0), 0.42 + 0.2 * uEye.z));
        c = mix(c, vec3(1.0), max(disc(p - vec2(-0.24, 0.26), 0.17), disc(p - vec2(0.24, -0.14), 0.08)));
        // The lid is a fold of the coat coming down.
        float lid = smoothstep(-0.02, 0.02, e.y - (1.04 - 0.12 * e.x * e.x - uEye.w * 2.1));
        lit = c * (1.0 - lid);
        diffuseColor.rgb = mix(c, uCoat, lid);
      }`,
    fragmentLight: "totalEmissiveRadiance += lit * 0.3;",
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
  }
  const all = mergeGeometries(strands)
  for (const s of strands) s.dispose()
  return all
}

/** A carpeted perch on a rope-wound post, cut as coarsely as the cat. */
function tower(): { post: THREE.BufferGeometry; perch: THREE.BufferGeometry } {
  const profile: THREE.Vector2[] = []
  const { top, radius, thick, z, turns } = CAT_SPEC.tower
  const turn = 1.5
  for (let i = 0; i <= turns * 2; i++) profile.push(new THREE.Vector2(i % 2 ? 2.65 : 2.25, (i / 2) * turn))
  const post = new THREE.LatheGeometry(profile, 9).translate(0, top - thick - turns * turn, z)
  return { post, perch: new THREE.CylinderGeometry(radius[0], radius[1], thick, 15, 1).translate(0, top - thick / 2, z) }
}

export class TankCat {
  readonly group: THREE.Group
  readonly parts: CatParts
  ready = false
  private readonly eye: EyeUniforms = { uEye: { value: new THREE.Vector4(0, 0, 0.25, 0) } }
  private readonly water: WaterUniforms
  private readonly owned: Array<{ dispose(): void }> = []

  constructor(water: WaterUniforms) {
    this.water = water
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

  attach(meshes: CatMeshes): void {
    const { parts, water, owned } = this
    const coat = coatMaterial(water)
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
    for (const [id, parent] of Object.entries(place)) this.add(parent, toGeometry(meshes[id]!), coat)
    const { radius } = CAT_SPEC.tail
    const tail = toGeometry(meshes.tail!)
    parts.tailSegments.forEach((bone, i) => {
      const r = radius[0] + ((radius[1] - radius[0]) * i) / (parts.tailSegments.length - 1)
      this.add(bone, tail, coat).scale.set(r, 1, r)
    })

    const eye = eyeMaterial(water, this.eye)
    const ball = new THREE.SphereGeometry(CAT_SPEC.eye.radius, 32, 24)
    for (const [socket, out] of [[parts.eyeL, -1], [parts.eyeR, 1]] as const) {
      const mesh = this.add(socket, ball, eye)
      mesh.scale.z = CAT_SPEC.eye.flat
      mesh.rotation.set(CAT_SPEC.eye.tilt, out * 0.34, 0)
    }
    const hair = patchWater(new THREE.MeshBasicMaterial({ color: "#d9dde4", transparent: true, opacity: 0.55 }), water, { key: "cat-whisker", caustics: false, fragmentColor: ABOVE_WATER })
    this.add(parts.headPivot, whiskers(), hair)

    const stand = tower()
    const wood = (color: string) =>
      patchWater(new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true }), water, { key: "cat-tower", caustics: false, fragmentColor: ABOVE_WATER, fragmentLight: WATER_BOUNCE })
    const rope = wood("#8a7350")
    const carpet = wood("#4a4656")
    this.add(this.group, stand.post, rope)
    this.add(this.group, stand.perch, carpet)
    owned.push(coat, eye, hair, rope, carpet)
    this.ready = true
  }

  /** Copy what the animation decided into the eye shader. */
  update(state: CatAnimationState): void {
    this.eye.uEye.value.set(state.lookX, CAT_SPEC.eye.lift - state.lookY, state.pupilDilation, state.lid)
  }

  dispose(): void {
    for (const o of this.owned) o.dispose()
  }
}
