/**
 * The tank as a place: water, light, seabed, plants and schools of one
 * environment, and the swap to another. Assets stream in from the asset
 * factory; each batch rises out of the sand when it arrives.
 */
import * as THREE from "three"

import { FLOOR_Y, TANK_CENTER_Y, TANK_HALF_D, TANK_HALF_W } from "@/blocks/fishTankLayout"
import { TANK_ENVIRONMENTS } from "@/fish/env/environments"
import type { ScatterSpec, TankEnvironment, WaterMood } from "@/fish/env/schema"
import { scatter, type Lamp, type PlacedProp } from "@/fish/env/scatter"
import { buildTerrain, heightField } from "@/fish/env/terrain"
import type { AssetFactory } from "@/fish/gen/client"
import type { MeshData } from "@/fish/gen/mesh"
import { ambientLight } from "./ambientLight"
import { toGeometry } from "./geometry"
import { createMotes } from "./motes"
import { createParticles } from "./particles"
import { PropBatch } from "./scenery"
import { SchoolMesh, type Threat } from "./schools"
import { groundMaterial, sceneryMaterial, type GrainUniform } from "./sceneryMaterial"
import { createShell } from "./shell"
import { tiledTexture } from "./textures"
import { MAX_LAMPS, MAX_SHADES, createWaterUniforms, type WaterUniforms } from "./water"

export type Mood = "day" | "night"

export interface WorldOptions {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  tier: 0 | 1
  /** Shadow map size, 0 off. */
  shadow: number
  /** No fades or growth: everything is simply there. */
  still: boolean
  factory: AssetFactory
  onState: (s: { environment: string; ready: boolean }) => void
}

export interface WorldFrame {
  camera: THREE.PerspectiveCamera
  dt: number
  /** Real seconds since the last frame, for changes that must not wait on a slow GPU. */
  elapsed: number
  /** Shader clock. */
  time: number
  /** Swim clock of the schools. */
  schoolTime: number
  /** 0 seen from the room .. 1 inside the water. */
  open: number
  threats: readonly Threat[]
  /** x, y, z, radius of the big fish. */
  shades: ReadonlyArray<readonly [number, number, number, number]>
}

/** Seconds for the water to close in and to clear again. */
const MURK_IN = 0.7
const MURK_OUT = 1.3
/** How much thicker the water gets in between. */
const MURK = 9
const GROW_SECONDS = 1.6
const WARM_SECONDS = 2.5
/** Brightness of a lamp next to its flame. */
const LAMP_POWER = 7

interface Stage {
  id: string
  env: TankEnvironment
  root: THREE.Group
  far: THREE.Group
  growing: Array<{ value: number }>
  schools: SchoolMesh[]
  batches: Array<{ batch: PropBatch; far: boolean }>
  motes: THREE.Points
  lamps: Lamp[]
  /** The lamps turn up slowly once they stand: 0..1. */
  warm: number
  alive: boolean
}

type MoodNumbers = { colors: Record<"uWaterDeep" | "uWaterMid" | "uWaterTop" | "uSunGlow" | "uDepthTint" | "uCausticColor", THREE.Color>; sigma: THREE.Vector3; sun: THREE.Vector3; caustic: THREE.Vector3 }

function moodNumbers(m: WaterMood): MoodNumbers {
  return {
    colors: {
      uWaterDeep: new THREE.Color(m.deep),
      uWaterMid: new THREE.Color(m.mid),
      uWaterTop: new THREE.Color(m.top),
      uSunGlow: new THREE.Color(m.sunGlow).multiplyScalar(Math.min(1, m.sun.intensity / 3)),
      uDepthTint: new THREE.Color(m.depthTint),
      uCausticColor: new THREE.Color(m.caustic.color).multiplyScalar(m.sun.intensity / 3),
    },
    sigma: new THREE.Vector3(...m.sigma),
    sun: new THREE.Vector3(...m.sun.dir).normalize(),
    caustic: new THREE.Vector3(m.caustic.strength, m.caustic.size, m.caustic.speed),
  }
}

export class TankWorld {
  readonly water: WaterUniforms = createWaterUniforms()
  readonly anisotropy: number
  /** Post settings of the current mood; read by the composer every frame. */
  mood: WaterMood
  private readonly o: WorldOptions
  private readonly grain: GrainUniform
  private readonly sun = new THREE.DirectionalLight()
  private readonly shell: ReturnType<typeof createShell>
  private readonly pixel = { value: 720 }
  private readonly textures: THREE.Texture[] = []
  private ambient: THREE.WebGLRenderTarget | null = null
  private stage: Stage | null = null
  private wanted: { id: string; mood: Mood }
  private shown: { id: string; mood: Mood } | null = null
  private numbers: MoodNumbers
  /** -MURK_IN .. MURK_OUT while a swap is under way, else MURK_OUT. */
  private swap = MURK_OUT
  private disposed = false
  private plain = false
  private readonly frustum = new THREE.Frustum()
  private readonly viewProjection = new THREE.Matrix4()

  constructor(o: WorldOptions, id: string, mood: Mood) {
    this.o = o
    this.wanted = { id, mood }
    this.mood = TANK_ENVIRONMENTS[id]![mood]
    this.numbers = moodNumbers(this.mood)
    this.anisotropy = Math.min(8, o.renderer.capabilities.getMaxAnisotropy())
    const flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 128]), 1, 1)
    flat.needsUpdate = true
    this.grain = { value: flat }
    this.textures.push(flat)
    void o.factory.get("textures", { caustic: o.tier ? 512 : 256 }).then((t) => {
      const caustic = tiledTexture(t.caustic, this.anisotropy)
      const grain = tiledTexture(t.grain, this.anisotropy)
      this.textures.push(caustic, grain)
      this.water.uCausticMap.value = caustic
      this.grain.value = grain
    })

    this.sun.target.position.set(0, TANK_CENTER_Y, 0)
    if (o.shadow > 0) {
      this.sun.castShadow = true
      this.sun.shadow.mapSize.set(o.shadow, o.shadow)
      this.sun.shadow.bias = -0.0006
      this.sun.shadow.normalBias = 0.09
      Object.assign(this.sun.shadow.camera, { near: 1, far: 190, left: -52, right: 52, top: 46, bottom: -46 })
      this.sun.shadow.camera.updateProjectionMatrix()
      // Scenery stands still: its shadow is drawn once per change, not per frame.
      o.renderer.shadowMap.autoUpdate = false
    }
    o.scene.add(this.sun, this.sun.target)
    this.shell = createShell(this.water)
    o.scene.add(this.shell.group)
    this.settle()
  }

  /** Pick what to show; the water clouds over while it changes. */
  show(id: string, mood: Mood): void {
    if (id === this.wanted.id && mood === this.wanted.mood) return
    this.wanted = { id, mood }
    // Fetch the next place while the water is still clearing the old one.
    this.preload(TANK_ENVIRONMENTS[id]!)
    if (this.o.still) this.settle()
    else if (this.swap >= 0) this.swap = -MURK_IN
  }

  setRoom(top: THREE.ColorRepresentation, low: THREE.ColorRepresentation): void {
    this.water.uRoomTop.value.set(top)
    this.water.uRoomLow.value.set(low)
  }

  /** Make the wanted place the real one. */
  private settle(): void {
    const { id, mood } = this.wanted
    const env = TANK_ENVIRONMENTS[id]!
    this.mood = env[mood]
    this.numbers = moodNumbers(this.mood)
    if (this.shown?.id !== id) {
      this.clearStage()
      this.build(id, env)
    }
    this.shown = { id, mood }
    this.applyLight()
    if (this.o.shadow > 0) this.o.renderer.shadowMap.needsUpdate = true
  }

  private applyLight(): void {
    const { renderer, scene } = this.o
    const { sun, ambient } = this.mood
    const n = this.numbers
    for (const [k, c] of Object.entries(n.colors)) (this.water[k as keyof MoodNumbers["colors"]].value as THREE.Color).copy(c)
    this.water.uSunDir.value.copy(n.sun)
    this.water.uCaustic.value.copy(n.caustic)
    this.water.uSigma.value.copy(n.sigma)
    this.sun.color.set(sun.color)
    this.sun.intensity = sun.intensity
    this.sun.position.copy(n.sun).multiplyScalar(95).add(this.sun.target.position)
    const next = ambientLight(renderer, { top: new THREE.Color(ambient.top), side: new THREE.Color(ambient.side), ground: new THREE.Color(ambient.ground), window: ambient.window })
    scene.environment = next.texture
    scene.environmentIntensity = ambient.intensity
    this.ambient?.dispose()
    this.ambient = next
  }

  /** The light mesh of a prop, and the detailed one where this device and place use it. */
  private async prop(s: Pick<ScatterSpec, "prop" | "far">): Promise<{ light: MeshData[]; near: MeshData[] | null }> {
    const { factory, tier } = this.o
    const [light, near] = await Promise.all([
      factory.get("prop", { id: s.prop, tier: 0 }),
      tier && !s.far ? factory.get("prop", { id: s.prop, tier: 1 }) : null,
    ])
    return { light, near }
  }

  private preload(env: TankEnvironment): void {
    for (const s of env.scatter) void this.prop(s).catch(() => {})
  }

  private build(id: string, env: TankEnvironment): void {
    const { scene, tier, onState } = this.o
    const stage: Stage = { id, env, root: new THREE.Group(), far: new THREE.Group(), growing: [], schools: [], batches: [], motes: createMotes(env, tier, this.water, this.pixel), lamps: [], warm: 0, alive: true }
    stage.root.name = `env:${id}`
    stage.root.add(stage.far)
    this.stage = stage
    onState({ environment: id, ready: false })

    const land = buildTerrain(id, env.ground, tier)
    const near = new THREE.Mesh(toGeometry(land.near), groundMaterial(env.ground, this.water, this.grain))
    near.receiveShadow = true
    near.name = "ground"
    const far = new THREE.Mesh(toGeometry(land.far), groundMaterial(env.ground, this.water, this.grain, true))
    stage.root.add(near)
    stage.far.add(far)
    stage.root.add(createParticles(env, tier, this.water, this.pixel), stage.motes)
    scene.add(stage.root)

    this.preload(env)
    void Promise.allSettled([this.plant(stage), ...env.schools.map((s) => this.release(stage, s))]).then((all) => {
      if (!stage.alive) return
      // Missing props never take the tank down; say so once.
      for (const r of all) if (r.status === "rejected") console.warn("[aquarium] asset build failed", r.reason)
      onState({ environment: id, ready: true })
    })
  }

  /** Scatter the props, in file order so later rows can grow on earlier ones. */
  private async plant(stage: Stage): Promise<void> {
    const { env, id } = stage
    const built = new Map<string, { light: MeshData[]; near: MeshData[] | null }>()
    const key = (s: Pick<ScatterSpec, "prop" | "far">) => `${s.prop}|${s.far === true}`
    const steps = scatter({
      id,
      env,
      tier: this.o.tier,
      ground: heightField(id, env.ground),
      // Both tiers perch on the light mesh, so every device grows the same reef.
      meshes: (prop, far) => built.get(key({ prop, far }))?.light ?? [],
    })
    for (const s of env.scatter) built.set(key(s), await this.prop(s))
    if (!stage.alive || this.disposed) return
    let batch = 0
    const lamps: Lamp[] = []
    for (const placed of steps) {
      const { light, near } = built.get(key(placed))!
      lamps.push(...placed.lamps)
      this.place(stage, placed, light[placed.variant]!, near?.[placed.variant] ?? null, batch)
      // A few batches per frame keeps the main thread smooth.
      if (++batch % 6 === 0) await new Promise((r) => setTimeout(r, 0))
      if (!stage.alive || this.disposed) return
    }
    this.lightLamps(stage, lamps)
    if (this.o.shadow > 0) this.o.renderer.shadowMap.needsUpdate = true
  }

  private lightLamps(stage: Stage, lamps: Lamp[]): void {
    stage.lamps = lamps
    const { uLamp, uLampColor } = this.water
    for (let i = 0; i < MAX_LAMPS; i++) {
      const l = lamps[i]
      uLamp.value[i]!.set(...(l?.at ?? [0, 0, 0]), l?.reach ?? 0)
      if (l) uLampColor.value[i]!.setRGB(...l.color, THREE.LinearSRGBColorSpace).multiplyScalar(LAMP_POWER)
    }
    stage.warm = this.o.still ? 1 : 0
  }

  private place(stage: Stage, p: PlacedProp, light: MeshData, near: MeshData | null, order: number): void {
    const leaf = light.fx.some((v, k) => k % 4 === 3 && v > 0)
    const grow = { value: this.o.still ? 1 : -order * 0.03 }
    if (!this.o.still) stage.growing.push(grow)
    const plain = leaf ? "leaf" : "solid"
    const material = sceneryMaterial(p.painted ? "lamp" : plain, this.water, { grain: this.grain, far: p.far, grow })
    // Plants sway past their resting bounds.
    const batch = new PropBatch(p.placement, toGeometry(light), near && toGeometry(near), material, leaf ? 3 : 0)
    batch.setShadows(!p.far, !p.far)
    batch.group.name = p.prop
    stage.batches.push({ batch, far: p.far })
    ;(p.far ? stage.far : stage.root).add(batch.group)
  }

  private async release(stage: Stage, s: TankEnvironment["schools"][number]): Promise<void> {
    const asset = await this.o.factory.get("creature", { id: s.species, tier: 0, skin: [256, 128] })
    if (!stage.alive || this.disposed) return
    const school = new SchoolMesh(s, s.count[this.o.tier], asset, this.water, this.anisotropy)
    stage.schools.push(school)
    stage.root.add(school.mesh)
  }

  private clearStage(): void {
    const { stage } = this
    if (!stage) return
    stage.alive = false
    this.o.scene.remove(stage.root)
    for (const s of stage.schools) s.dispose()
    for (const { batch } of stage.batches) {
      batch.group.removeFromParent()
      batch.dispose()
    }
    stage.root.traverse((n) => {
      const m = n as THREE.Mesh
      m.geometry?.dispose()
      ;(m.material as THREE.Material | undefined)?.dispose()
    })
    this.stage = null
  }

  /** Strength of the glowing trails behind the fish here. */
  get wake(): number {
    return this.stage?.env.wake ?? 0
  }

  setPixelHeight(px: number): void {
    this.pixel.value = px
  }

  update(f: WorldFrame): void {
    const { water, stage } = this
    if (this.swap < MURK_OUT) {
      const before = this.swap
      this.swap = Math.min(MURK_OUT, this.swap + f.elapsed)
      if (before < 0 && this.swap >= 0) this.settle()
      const k = this.swap < 0 ? 1 + this.swap / MURK_IN : 1 - this.swap / MURK_OUT
      water.uSigma.value.copy(this.numbers.sigma).multiplyScalar(1 + MURK * k * k * (3 - 2 * k))
    }
    water.uTime.value = f.time
    water.uOpen.value = f.open
    for (let i = 0; i < MAX_SHADES; i++) {
      const s = f.shades[i]
      const v = water.uShade.value[i]!
      if (s) v.set(s[0], s[1], s[2], s[3])
      else v.w = 0
    }
    this.shell.update(f.camera)
    if (!stage) return
    if (stage.lamps.length) stage.warm = Math.min(1, stage.warm + f.elapsed / WARM_SECONDS)
    water.uLampOn.value = this.mood.lamps * stage.warm
    stage.motes.visible = this.mood.motes > 0
    ;(stage.motes.material as THREE.ShaderMaterial).uniforms.uMotes!.value = this.mood.motes
    stage.far.visible = f.open > 0.01
    // The shadow map is drawn from the same meshes, and needs all of them once.
    const whole = this.o.shadow > 0 && this.o.renderer.shadowMap.needsUpdate
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(f.camera.projectionMatrix, f.camera.matrixWorldInverse))
    for (const { batch, far } of stage.batches) {
      if (whole) batch.showAll()
      else if (!far || stage.far.visible) batch.update(this.frustum, f.camera.position, !this.plain)
    }
    if (stage.growing.length) {
      for (const g of stage.growing) g.value = Math.min(1, g.value + f.elapsed / GROW_SECONDS)
      stage.growing = stage.growing.filter((g) => g.value < 1)
    }
    for (const s of stage.schools) s.update(f.schoolTime, f.dt, f.threats)
  }

  /** Light meshes only, even up close. */
  simplify(): void {
    this.plain = true
  }

  /** Ground height under a point, for shadows, pellets and ripples. */
  groundAt(x: number, z: number): number {
    const { stage } = this
    if (!stage || Math.abs(x) > TANK_HALF_W || Math.abs(z) > TANK_HALF_D) return FLOOR_Y
    return heightField(stage.id, stage.env.ground)(x, z)
  }

  dispose(): void {
    this.disposed = true
    this.clearStage()
    this.shell.dispose()
    this.ambient?.dispose()
    this.sun.dispose()
    for (const t of this.textures) t.dispose()
  }
}
