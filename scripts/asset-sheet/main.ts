/**
 * Contact sheet of the generated aquarium assets, for looking at them.
 * `npm run dev`, then open /CatPortfolio/scripts/asset-sheet/index.html
 *   ?kind=creatures|props|cat  &ids=a,b  &tier=0|1  &yaw=degrees  &pitch=degrees  &phase=radians
 */
import * as THREE from "three"

import { buildCreature } from "@/fish/gen/creatures/bodies"
import { paintSkin } from "@/fish/gen/creatures/skin"
import SPECIES from "@/fish/gen/creatures/species.json"
import { buildProp, type Tier } from "@/fish/gen/generators"
import PROPS from "@/fish/gen/props.json"
import type { CreatureSpec, PropSpec } from "@/fish/gen/schemas"
import { causticTexture, grainTexture, type TextureData } from "@/fish/gen/textures"
import { ambientLight } from "@/fish/scene/ambientLight"
import { bodyMaterial, skinTexture, finMaterial, swimUniforms } from "@/fish/scene/creatureMaterial"
import { TankCat } from "@/fish/scene/tankCat"
import { buildCat } from "@/fish/gen/cat/build"
import { toGeometry } from "@/fish/scene/geometry"
import { sceneryMaterial } from "@/fish/scene/sceneryMaterial"
import { tiledTexture } from "@/fish/scene/textures"
import { createWaterUniforms } from "@/fish/scene/water"

const q = new URLSearchParams(location.search)
const kind = q.get("kind") ?? "creatures"
const tier = Number(q.get("tier") ?? 1) as Tier
const W = innerWidth
const H = innerHeight
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(devicePixelRatio)
renderer.setSize(W, H)
renderer.toneMapping = THREE.ACESFilmicToneMapping
document.body.append(renderer.domElement)

const tex = (t: TextureData) => tiledTexture(t)
const water = createWaterUniforms()
water.uSigma.value.set(0.002, 0.001, 0.001)
water.uWaterDeep.value.set("#06222f")
water.uWaterMid.value.set("#0f4a5e")
water.uWaterTop.value.set("#8fd8e0")
water.uSunGlow.value.set("#fff0cc")
water.uCausticMap.value = tex(causticTexture(256, 7))
water.uCaustic.value.set(Number(q.get("caustic") ?? 0.35), 14, 1)
const grain = { value: tex(grainTexture(256, 3)) }

const scene = new THREE.Scene()
scene.background = new THREE.Color("#123c4c")
scene.environment = ambientLight(renderer, { top: new THREE.Color("#a9dbe6"), side: new THREE.Color("#2f6d80"), ground: new THREE.Color("#4a5a50"), window: 2.5 }).texture
scene.environmentIntensity = 0.9
const sun = new THREE.DirectionalLight("#fff3dc", 2.6)
sun.position.set(6, 14, 9)
scene.add(sun)

const yaw = (Number(q.get("yaw") ?? 60) * Math.PI) / 180
const pitch = (Number(q.get("pitch") ?? 8) * Math.PI) / 180
const source: Record<string, unknown> = kind === "creatures" ? SPECIES : PROPS
const ids = q.get("ids")?.split(",") ?? (kind === "cat" ? ["cat"] : Object.keys(source))
const items: Array<{ id: string; node: THREE.Object3D; tris: number }> = []

const makers: Record<string, (id: string) => void> = {
  creatures: (id) => {
    const spec = (SPECIES as unknown as Record<string, CreatureSpec>)[id]!
    const mesh = buildCreature(spec, tier)
    const swim = swimUniforms(spec, spec.plan === "ray" ? spec.wing.span * spec.length : spec.length * 0.5)
    swim.uSwim.value.x = Number(q.get("phase") ?? 0.8)
    const t = skinTexture(paintSkin(id, spec, 512, 256), 8)
    const node = new THREE.Group()
    if (mesh.body.index.length) node.add(new THREE.Mesh(toGeometry(mesh.body, true), bodyMaterial(spec, t, swim, water)))
    if (mesh.fins.index.length) node.add(new THREE.Mesh(toGeometry(mesh.fins, true), finMaterial(spec, swim, water)))
    items.push({ id, node, tris: (mesh.body.index.length + mesh.fins.index.length) / 3 })
  },
  cat: () => {
    const cat = new TankCat(water)
    cat.attach(buildCat())
    cat.parts.hitBox.visible = false
    water.uRoomTop.value.set("#22394a")
    items.push({ id: "cat", node: cat.group, tris: 0 })
  },
  props: (id) => {
    const spec = (PROPS as unknown as Record<string, PropSpec>)[id]!
    const mats = [sceneryMaterial("solid", water, { grain }), sceneryMaterial("leaf", water, { grain })]
    buildProp(spec, tier).forEach((m, i) => {
      const leaf = m.fx.some((v, k) => k % 4 === 3 && v > 0)
      items.push({ id: `${id}.${i}`, node: new THREE.Mesh(toGeometry(m), mats[leaf ? 1 : 0]), tris: m.index.length / 3 })
    })
  },
}
const t0 = performance.now()
for (const id of ids) makers[kind]!(id)
console.log(`built in ${Math.round(performance.now() - t0)} ms`)

const cols = Number(q.get("cols") ?? Math.ceil(Math.sqrt((items.length * W) / H / 1.4)))
const rows = Math.ceil(items.length / cols)
const cw = W / cols
const ch = H / rows
renderer.setScissorTest(true)
items.forEach((it, i) => {
  const x = (i % cols) * cw
  const y = Math.floor(i / cols) * ch
  scene.add(it.node)
  const box = new THREE.Box3().setFromObject(it.node)
  const c = box.getCenter(new THREE.Vector3())
  // `lift` looks above the middle, for the cat on its tall post.
  c.y += Number(q.get("lift") ?? 0)
  const r = box.getSize(new THREE.Vector3()).length() / 2
  const cam = new THREE.PerspectiveCamera(30, cw / ch, 0.05, 400)
  const d = (r / Math.sin(Math.PI / 12)) * Number(q.get("zoom") ?? 0.82)
  cam.position.set(c.x + Math.sin(yaw) * Math.cos(pitch) * d, c.y + Math.sin(pitch) * d, c.z + Math.cos(yaw) * Math.cos(pitch) * d)
  cam.lookAt(c)
  renderer.setViewport(x, H - y - ch, cw, ch)
  renderer.setScissor(x, H - y - ch, cw, ch)
  renderer.render(scene, cam)
  scene.remove(it.node)
  const label = document.createElement("div")
  label.textContent = `${it.id} · ${it.tris} tris`
  label.style.cssText = `position:absolute;left:${x + 6}px;top:${y + 4}px;color:#dff;font:11px system-ui`
  document.body.append(label)
})
document.title = "ready"
