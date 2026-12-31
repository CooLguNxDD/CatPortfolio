/** A big interactive fish: one per portfolio project. */
import * as THREE from "three"

import { TAU } from "@/fish/gen/field"
import { SPECIES_SPECS, type JobResult } from "@/fish/gen/jobs"
import { bodyMaterial, creatureTextures, finMaterial, swimUniforms, type SwimUniforms } from "./creatureMaterial"
import { toGeometry } from "./geometry"
import type { WaterUniforms } from "./water"

export interface HeroFrame {
  dt: number
  /** Current speed against cruise speed, 0..2. */
  effort: number
  /** Turn rate, radians per second. */
  turn: number
  /** 0..1 */
  opacity: number
  /** Rim light: 0 none .. 1 focused. */
  highlight: number
}

export class Hero {
  readonly group = new THREE.Group()
  readonly species: string
  /** Radius of the soft shadow under it, at scale 1. */
  readonly girth: number
  ready = false
  private readonly swim: SwimUniforms
  private materials: THREE.MeshStandardMaterial[] = []
  private readonly owned: Array<{ dispose(): void }> = []

  constructor(species: string) {
    this.species = species
    const spec = SPECIES_SPECS[species]!
    const half = spec.plan === "ray" ? spec.wing.span * spec.length : spec.length * 0.5
    this.girth = spec.plan === "ray" ? half * 0.8 : spec.length * 0.36
    this.swim = swimUniforms(spec, half)
    this.swim.uSwim.value.x = Math.random() * TAU
    // Generous invisible target: thin fish are hard to tap, and it exists before the mesh does.
    const hit = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }))
    hit.scale.set(spec.plan === "fish" ? spec.length * 0.16 : half * 0.7, spec.length * 0.2, spec.length * 0.5)
    hit.visible = true
    hit.name = "hit"
    this.group.add(hit)
    this.owned.push(hit.geometry, hit.material as THREE.Material)
  }

  /** The generated mesh has arrived. */
  attach(asset: JobResult<"creature">, scales: THREE.Texture, water: WaterUniforms, anisotropy: number): void {
    const spec = SPECIES_SPECS[this.species]!
    const tex = creatureTextures(asset.skin, scales, anisotropy)
    this.owned.push(tex.skin)
    const parts: Array<[typeof asset.mesh.body, THREE.MeshStandardMaterial, number]> = [
      [asset.mesh.body, bodyMaterial(spec, tex, this.swim, water), 1],
      [asset.mesh.fins, finMaterial(spec, this.swim, water), 2],
    ]
    for (const [data, material, order] of parts) {
      this.owned.push(material)
      if (!data.index.length) continue
      const geometry = toGeometry(data, true)
      const mesh = new THREE.Mesh(geometry, material)
      mesh.renderOrder = order
      // The hit volume answers rays; the mesh bends on the GPU and would lie.
      mesh.raycast = () => {}
      mesh.castShadow = false
      this.group.add(mesh)
      this.owned.push(geometry)
      this.materials.push(material)
    }
    this.ready = true
  }

  update({ dt, effort, turn, opacity, highlight }: HeroFrame): void {
    const spec = SPECIES_SPECS[this.species]!
    const { uSwim, uBody, uLook } = this.swim
    uSwim.value.x += dt * spec.motion.rate * TAU * (0.45 + 0.75 * effort)
    uSwim.value.y = spec.motion.amp * (0.7 + 0.5 * Math.min(1.6, effort))
    const bend = Math.max(-0.45, Math.min(0.45, -turn * 0.28))
    uBody.value.x += (bend - uBody.value.x) * Math.min(1, dt * 4)
    uLook.value.y += (highlight - uLook.value.y) * Math.min(1, dt * 5)
    for (const m of this.materials) m.opacity = opacity
  }

  dispose(): void {
    for (const o of this.owned) o.dispose()
  }
}
