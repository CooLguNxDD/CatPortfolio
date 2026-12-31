/** Draws a school with one instanced mesh; motion comes from schoolMotion.ts. */
import * as THREE from "three"

import type { SchoolSpec } from "@/fish/env/schema"
import { TAU, hashString } from "@/fish/gen/field"
import { SPECIES_SPECS, type JobResult } from "@/fish/gen/jobs"
import { bodyMaterial, creatureTextures, finMaterial, swimUniforms, type SwimUniforms } from "./creatureMaterial"
import { schoolGeometry, toGeometry } from "./geometry"
import { createSchool, fishAt, type Pose, type School } from "./schoolMotion"
import type { WaterUniforms } from "./water"

/** Things the school keeps away from: the cursor, the big fish. */
export interface Threat extends Pose {
  radius: number
}

const LOOK_AHEAD = 0.12

export class SchoolMesh {
  readonly mesh: THREE.InstancedMesh
  private readonly school: School
  private readonly swim: SwimUniforms
  private readonly rate: number
  private readonly upright: boolean
  private readonly traits: THREE.InstancedBufferAttribute
  private readonly yaw: Float32Array
  private readonly skin: THREE.Texture
  private readonly m = new THREE.Matrix4()
  private readonly q = new THREE.Quaternion()
  private readonly e = new THREE.Euler(0, 0, 0, "YXZ")
  private readonly p = new THREE.Vector3()
  private readonly s = new THREE.Vector3()
  private readonly now: Pose = { x: 0, y: 0, z: 0 }
  private readonly next: Pose = { x: 0, y: 0, z: 0 }

  constructor(spec: SchoolSpec, count: number, asset: JobResult<"creature">, scales: THREE.Texture, water: WaterUniforms, anisotropy: number) {
    const creature = SPECIES_SPECS[spec.species]!
    this.school = createSchool(spec, count, hashString(spec.species))
    this.swim = swimUniforms(creature, creature.length * 0.5)
    this.rate = creature.motion.rate * TAU
    this.upright = creature.plan === "jelly"
    const tex = creatureTextures(asset.skin, scales, anisotropy)
    this.skin = tex.skin
    const geometry = this.upright ? toGeometry(asset.mesh.fins, true) : schoolGeometry(asset.mesh)
    const traits = new Float32Array(count * 4)
    this.school.fish.forEach((f, i) => traits.set([f.seed * 40, 0.85 + f.seed * 0.3, 0, 0.85 + f.seed * 0.3], i * 4))
    this.traits = new THREE.InstancedBufferAttribute(traits, 4)
    this.traits.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute("aFish", this.traits)
    this.mesh = new THREE.InstancedMesh(geometry, this.upright ? finMaterial(creature, this.swim, water) : bodyMaterial(creature, tex, this.swim, water, true), count)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.name = `school:${spec.species}`
    if (this.upright) this.mesh.renderOrder = 3
    this.yaw = new Float32Array(count)
  }

  update(t: number, dt: number, threats: readonly Threat[]): void {
    const { school, now, next } = this
    this.swim.uSwim.value.x = t * this.rate
    const traits = this.traits.array as Float32Array
    const ease = Math.min(1, dt * 2.4)
    school.fish.forEach((f, i) => {
      fishAt(school, f, t, now)
      fishAt(school, f, t + LOOK_AHEAD, next)
      let ax = 0
      let ay = 0
      let az = 0
      for (const h of threats) {
        const dx = now.x + f.px - h.x
        const dy = now.y + f.py - h.y
        const dz = now.z + f.pz - h.z
        const d = Math.hypot(dx, dy, dz) || 1
        if (d > h.radius) continue
        const push = ((h.radius - d) / d) * 0.9
        ax += dx * push
        ay += dy * push * 0.5
        az += dz * push
      }
      const vx = (ax - f.px) * ease
      const vz = (az - f.pz) * ease
      f.px += vx
      f.py += (ay - f.py) * ease
      f.pz += vz
      const step = dt > 0 ? LOOK_AHEAD / dt : 0
      const fx = next.x - now.x + vx * step
      const fy = next.y - now.y
      const fz = next.z - now.z + vz * step
      let turn = 0
      if (this.upright) {
        this.e.set(Math.sin(t * 0.3 + f.seed * 20) * 0.16, f.seed * TAU, Math.cos(t * 0.27 + f.seed * 30) * 0.16)
      } else {
        const want = Math.atan2(fx, fz)
        let d = want - this.yaw[i]!
        d -= Math.round(d / TAU) * TAU
        turn = d * Math.min(1, dt * 5)
        this.yaw[i] = this.yaw[i]! + turn
        this.e.set(-Math.atan2(fy, Math.hypot(fx, fz)) * 0.7, this.yaw[i]!, 0)
      }
      // Bend into the turn.
      const bend = i * 4 + 2
      traits[bend] = traits[bend]! + ((dt > 0 ? Math.max(-0.5, Math.min(0.5, (turn / dt) * -0.22)) : 0) - traits[bend]!) * ease
      this.p.set(now.x + f.px, now.y + f.py, now.z + f.pz)
      this.q.setFromEuler(this.e)
      this.s.setScalar(f.scale)
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s))
    })
    this.mesh.instanceMatrix.needsUpdate = true
    this.traits.needsUpdate = true
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.skin.dispose()
    this.mesh.dispose()
  }
}
