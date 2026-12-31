/**
 * One prop, many copies. Every frame the camera moves, copies outside the view
 * are dropped and the rest split into a detailed mesh (close by) and a light
 * one, so a dense seabed costs what is on screen, not what is planted.
 */
import * as THREE from "three"

import type { Placement } from "@/fish/env/scatter"

export interface DetailRule {
  /** Copies closer than this many of their own radii get the detailed mesh. */
  radii: number
  /** ... but never beyond this many units. */
  reach: number
}

export const DETAIL_RULE: DetailRule = { radii: 6.5, reach: 24 }

/** Sort copies into [detailed, light]; `visible` is the view test. Pure but for `out`. */
export function sortCopies(
  spheres: Float32Array,
  eye: { x: number; y: number; z: number },
  visible: (x: number, y: number, z: number, r: number) => boolean,
  rule: DetailRule | null,
  out: { near: number[]; light: number[] },
): void {
  out.near.length = 0
  out.light.length = 0
  for (let i = 0; i * 4 < spheres.length; i++) {
    const x = spheres[i * 4]!
    const y = spheres[i * 4 + 1]!
    const z = spheres[i * 4 + 2]!
    const r = spheres[i * 4 + 3]!
    if (!visible(x, y, z, r)) continue
    const close = rule !== null && Math.hypot(x - eye.x, y - eye.y, z - eye.z) < Math.min(rule.reach, r * rule.radii)
    ;(close ? out.near : out.light).push(i)
  }
}

const _sphere = new THREE.Sphere()

export class PropBatch {
  readonly group = new THREE.Group()
  private readonly placement: Placement
  private readonly light: THREE.InstancedMesh
  private readonly near: THREE.InstancedMesh | null
  private readonly spheres: Float32Array
  private readonly picked = { near: [] as number[], light: [] as number[] }

  /** Takes ownership of the geometries and the material. */
  constructor(placement: Placement, light: THREE.BufferGeometry, near: THREE.BufferGeometry | null, material: THREE.Material, slack: number) {
    this.placement = placement
    const copies = placement.tints.length / 3
    const make = (g: THREE.BufferGeometry) => {
      g.setAttribute("aTint", new THREE.InstancedBufferAttribute(new Float32Array(copies * 3), 3).setUsage(THREE.DynamicDrawUsage))
      const m = new THREE.InstancedMesh(g, material, copies)
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      m.frustumCulled = false
      this.group.add(m)
      return m
    }
    this.light = make(light)
    this.near = near ? make(near) : null
    light.computeBoundingSphere()
    const { center, radius } = light.boundingSphere!
    const matrix = new THREE.Matrix4()
    const c = new THREE.Vector3()
    this.spheres = new Float32Array(copies * 4)
    for (let i = 0; i < copies; i++) {
      matrix.fromArray(placement.matrices, i * 16)
      c.copy(center).applyMatrix4(matrix)
      this.spheres.set([c.x, c.y, c.z, radius * matrix.getMaxScaleOnAxis() + slack], i * 4)
    }
    this.showAll()
  }

  setShadows(cast: boolean, receive: boolean): void {
    for (const m of [this.light, this.near]) if (m) Object.assign(m, { castShadow: cast, receiveShadow: receive })
  }

  /** Every copy, light mesh only: what the shadow map is drawn from. */
  showAll(): void {
    this.fill(this.light, Array.from({ length: this.spheres.length / 4 }, (_, i) => i))
    if (this.near) this.near.count = 0
  }

  update(frustum: THREE.Frustum, eye: THREE.Vector3, detail = true): void {
    sortCopies(
      this.spheres,
      eye,
      (x, y, z, r) => {
        _sphere.center.set(x, y, z)
        _sphere.radius = r
        return frustum.intersectsSphere(_sphere)
      },
      this.near && detail ? DETAIL_RULE : null,
      this.picked,
    )
    this.fill(this.light, this.picked.light)
    if (this.near) this.fill(this.near, this.picked.near)
  }

  private fill(mesh: THREE.InstancedMesh, copies: readonly number[]): void {
    const matrices = mesh.instanceMatrix.array as Float32Array
    const tint = mesh.geometry.getAttribute("aTint") as THREE.InstancedBufferAttribute
    const tints = tint.array as Float32Array
    for (const [slot, i] of copies.entries()) {
      matrices.set(this.placement.matrices.subarray(i * 16, i * 16 + 16), slot * 16)
      tints.set(this.placement.tints.subarray(i * 3, i * 3 + 3), slot * 3)
    }
    mesh.count = copies.length
    mesh.visible = copies.length > 0
    mesh.instanceMatrix.needsUpdate = true
    tint.needsUpdate = true
  }

  dispose(): void {
    for (const m of [this.light, this.near]) {
      m?.geometry.dispose()
      m?.dispose()
    }
    ;(this.light.material as THREE.Material).dispose()
  }
}
