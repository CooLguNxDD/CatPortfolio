/**
 * Three.js fish-tank renderer — the only module that imports `three`.
 * Math: fishTankLayout · meshes: fish/gen · water, scenery, schools: fish/scene · tokens: fishTankTokens.
 * Dossier/HUD live in React components (react-app-guide: views stay DOM, canvas is WebGL only).
 *
 * Interaction wiring (see design/fish/README.md + fish/fishBus.ts): focus,
 * filter and bake state are read imperatively off the zustand store via
 * `subscribe` (never through props/refs mirrored at render time); dive
 * progress and the dossier anchor are bus-only observations, never React
 * state. `fish` and `highlightSlugs` are read through refs, keyed by
 * `rosterKey` (slug set only — an ask-mode patch that keeps the same
 * specimens, including a highlight/blurb-only `focus_fish` rebuild, must not
 * remount the WebGL scene or reset the camera). `immersive` is a real
 * scene-effect dependency; `themeKey` is not — a theme/accent switch resamples
 * `applyPalette` in place (see the theme effect below) so a visitor mid-dive
 * never gets kicked back to the surface or loses fish positions.
 */

import { useEffect, useRef } from "react"
import * as THREE from "three"
import { useFishTankStore } from "@/store"
import { fishBus } from "@/fish/fishBus"
import { createFrameChannel } from "@/fish/frameChannel"
import { isSubmerged } from "@/fish/tankMachine"
import { fishLitFactor, type FishFilter } from "@/fish/matchFish"
import {
  CAT_X,
  CAT_Z,
  CAT_FACE,
  clamp01,
  WATER_Y,
  FLOOR_Y,
  SWIM_Y_MIN,
  SWIM_Y_MAX,
  TANK_HALF_W,
  TANK_HALF_D,
  SURFACE_RADIUS,
  SUBMERGED_RADIUS,
  MAX_ORBIT_RADIUS,
  MIN_ORBIT_RADIUS,
  DEFAULT_PITCH,
  MAX_PITCH,
  MIN_PITCH,
  DIVE_PITCH_ARC,
  FOCUS_STANDOFF_BASE,
  FOCUS_STANDOFF_SCALE,
  TARGET_LERP_SPEED,
  ORBIT_LERP_SPEED,
  RADIUS_LERP_SPEED,
  clamp,
  computeFishPose,
  stageOrbitTarget,
  type FishSpecimenInput,
  type Vec3,
} from "./fishTankLayout"
import {
  resolveCircadianPhase,
  resolveTankThemePalette,
  tokenToHex,
  SPECIES_FALLBACK_HEX,
  SPECIES_TOKEN,
  resolveTankQuality,
  type CircadianMode,
  type TankThemePalette,
} from "./fishTankTokens"
import {
  CAMERA_CONFIG,
  RAYCAST_CONFIG,
  PARTICLE_CONFIG,
  WAKE_CONFIG,
  SHOCKWAVE_CONFIG,
  PELLET_CONFIG,
  INTERACTION_CONFIG,
  LABEL_CONFIG,
  CAT_CONFIG,
  POST_CONFIG,
  ANCHOR_CONFIG,
  SONAR_CONFIG,
} from "./fishTankConfig"
import { buildPointSprite } from "@/fish/pointSprite"
import { createCatAnimationState, stepCatAnimation } from "@/object3D/Cat/mesh/catGiantMesh"
import { DEFAULT_TANK_ENVIRONMENT } from "@/fish/env/environments"
import { assetFactory } from "@/fish/gen/client"
import { heroSpecies } from "@/fish/heroSpecies"
import { FishTags } from "@/components/fish/FishTags"
import { liftTag, pickLevels, tagRect, type Rect, type TagBox, type TagLevel } from "@/fish/labelLayout"
import { createRenderScale, isSoftwareGl } from "@/fish/renderScale"
import { Hero } from "@/fish/scene/hero"
import { TankCat } from "@/fish/scene/tankCat"
import type { Threat } from "@/fish/scene/schools"
import { TankWorld } from "@/fish/scene/world"
import { createTankComposer } from "@/fish/postprocessing/tankComposer"
import { createHoloReticle } from "@/fish/components/HoloReticle"
import { createArchHologram } from "@/fish/components/ArchHologram"
import { createCursorTracker, isFleeOnset, type CursorIntent } from "@/fish/cursorIntent"
import { worldYForDepth } from "@/fish/bathymetry"
import { projectSonarBlips, type SonarSource, type SonarBlip } from "@/fish/sonarProjection"
import { fishAudio } from "@/fish/fishAudio"
import { computeSteeringForce, type BoidAgent } from "@/fish/fishBoids"
import {
  behaviorTimeScale,
  createFishBehavior,
  stepFishBehavior,
  swimTarget,
  SENSE_DIST,
  type FishBehaviorState,
  type SensedFood,
} from "@/fish/fishBehavior"
import {
  bodySpeed,
  clampToBounds,
  createSwimBody,
  maxSpeedFor,
  minSpeedFor,
  stepSwimBody,
  type SwimBody,
} from "@/fish/fishLocomotion"
import { WakeTrailPool } from "@/fish/wakeTrails"
import { isDoubleTap, pinchRadius, pointerDistance, type TapSample } from "@/fish/touchGestures"
import type { DomainIdType } from "@/content/schema"

/** Stable empty highlight set — a per-render `[]` remounts the WebGL scene. */
const NO_HIGHLIGHTS: string[] = []

export interface FishTankCanvasProps {
  fish: FishSpecimenInput[]
  immersive?: boolean
  /** Bake highlight set — layout-derived, changes together with `fish`. */
  highlightSlugs?: string[]
  /** Theme id / accent stamp — remounts lights when the shell theme changes. */
  themeKey?: string
  /** Day/night cycle mode; `auto` follows the visitor's local clock. */
  circadian?: CircadianMode
  /** Environment id (fish/env/environments.json); swapped in place, never a remount. */
  environment?: string
}

/** What draws the tank, or "" when the browser keeps it secret. */
function glName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const info = gl.getExtension("WEBGL_debug_renderer_info")
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "")
}

/** Domain accent → three.js Color (oklch tokens resolved via browser). */
function domainColor(species: string): THREE.Color {
  const sp = species as DomainIdType
  const fallback = SPECIES_FALLBACK_HEX[sp] || SPECIES_FALLBACK_HEX.platform
  const key = SPECIES_TOKEN[sp] || "accent-platform"
  const hex = tokenToHex(key, Number.parseInt(fallback.slice(1), 16))
  return new THREE.Color(hex)
}

/** A project tag, measured once its words are on the page. */
interface FishTag {
  el: HTMLElement
  sizes: TagBox["sizes"]
  level: TagLevel
  /** Where it was drawn last, for pointing and clicking. */
  rect: Rect | null
}

function measureTag(el: HTMLElement): TagBox["sizes"] {
  const [animal, line] = LABEL_CONFIG.animalSize
  const words = el.querySelector<HTMLElement>(".ft-tag-words")
  const name = el.querySelector<HTMLElement>(".ft-tag-name")
  const open = (w = 0) => animal + w + LABEL_CONFIG.paddingRightPx
  const sizes = [[animal, line], [open(name?.offsetWidth), line], [open(words?.offsetWidth), Math.max(line, words?.offsetHeight ?? 0)]] as const
  sizes.forEach(([w, h], i) => {
    el.style.setProperty(`--w${i + 1}`, `${w}px`)
    el.style.setProperty(`--h${i + 1}`, `${h}px`)
  })
  return sizes
}

/** 0 while the tank is seen from the room, 1 once the camera has dived below its surface. */
function openWater(prog: number, cameraY: number): number {
  const ease = (t: number) => t * t * (3 - 2 * t)
  return ease(clamp((prog - 0.12) / 0.2, 0, 1)) * ease(clamp((WATER_Y + 1 - cameraY) / 3, 0, 1))
}

/** Wrap an angle delta into (-π, π] so banking doesn't spike at the seam. */
function shortestAngle(d: number): number {
  let a = d
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

/** Default-export lazy canvas — Three WebGL aquarium with procedural caustics & organic physics. */
export default function FishTankCanvas({
  fish,
  immersive = false,
  highlightSlugs = NO_HIGHLIGHTS,
  themeKey = "default",
  circadian = "auto",
  environment = DEFAULT_TANK_ENVIRONMENT,
}: FishTankCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const circadianRef = useRef(circadian)
  circadianRef.current = circadian
  const environmentRef = useRef(environment)
  environmentRef.current = environment
  const applyPaletteRef = useRef<((mode: CircadianMode) => void) | null>(null)

  // Scene lifetime is keyed on *roster* identity, not array identity. An
  // ask-mode patch replaces the whole fishTank block, so `fish` is a fresh
  // array on every turn — depending on it tore down and rebuilt the scene,
  // which the visitor reads as "the tank reset". Same slugs in the same order
  // => same scene, and unchanged fish keep their position and locomotion.
  const rosterKey = [...fish].map((f) => f.slug).sort().join("|")
  const highlightKey = highlightSlugs.join("|")
  const fishRef = useRef(fish)
  fishRef.current = fish
  // Highlights/blurbs are read imperatively, like `fish` — a highlight-only
  // patch (e.g. a focus_fish turn's re-scored dossier blurb) must not remount
  // the WebGL scene. `applyHighlightRef` lets the effect below refresh
  // filterRef without highlightKey being a scene-effect dependency.
  const highlightRef = useRef(highlightSlugs)
  highlightRef.current = highlightSlugs
  const applyHighlightRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const root = hostRef.current
    if (!root) return
    const host: HTMLDivElement = root
    // Latest specimens for this roster (blurbs/metrics may have been rewritten
    // by the same patch that kept the roster stable).
    const fish = fishRef.current

    // Discrete interaction state, read imperatively
    const focusedRef = { current: useFishTankStore.getState().focus }
    const depthFocusRef = { current: useFishTankStore.getState().depthFocus }
    const filterRef = { current: filterFromStore() }
    function filterFromStore(): FishFilter {
      const s = useFishTankStore.getState()
      return {
        query: s.query,
        domain: s.domain,
        highlightSlugs: highlightRef.current,
        bakeActive: s.bakeActive,
      }
    }
    const unsubStore = useFishTankStore.subscribe((s) => {
      focusedRef.current = s.focus
      depthFocusRef.current = s.depthFocus
      filterRef.current = filterFromStore()
    })
    applyHighlightRef.current = () => {
      filterRef.current = filterFromStore()
    }
    // Seeded from the store, not 0 — a remount (e.g. a roster patch) while
    // mid-dive must not snap the camera back to the surface before the next
    // `tank:progress` frame arrives.
    const progressChannel = createFrameChannel(
      fishBus,
      "tank:progress",
      useFishTankStore.getState().getProgress(),
    )
    const progRef = { current: progressChannel.get() }
    const unsubProgress = progressChannel.subscribe((v) => {
      progRef.current = v
    })

    const phase = resolveCircadianPhase(new Date(), circadian)
    let palette: TankThemePalette = resolveTankThemePalette(phase)
    const quality = resolveTankQuality()
    const tier = quality.tier === "high" ? 1 : 0
    // Night fauna drift instead of darting.
    let faunaScale = palette.faunaTimeScale

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(CAMERA_CONFIG.fov, 1, CAMERA_CONFIG.near, CAMERA_CONFIG.far)
    const renderer = new THREE.WebGLRenderer({
      // The composer multisamples its own target; the canvas only gets a quad.
      antialias: false,
      alpha: false,
    })
    // OutputPass reads renderer.toneMapping — without this it only did sRGB
    // conversion, no tone mapping, which is why the fish's atlas albedo needs
    // this the moment it stops being a black bloom-only occluder.
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    // Sunlight falls through the scenery; high tier only.
    renderer.shadowMap.enabled = quality.shadowMapSize > 0
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CAMERA_CONFIG.maxPixelRatio))
    // devicePixelRatio only changes when the window moves to a different-DPI
    // display (e.g. dragging between a laptop panel and an external monitor).
    // matchMedia's `resolution` query re-fires on that transition, so watch
    // it and re-apply pixel ratio instead of staying blurry/oversampled —
    // each firing re-subscribes at the new dppx since the query is a fixed
    // point, not a range.
    let dprMediaQuery: MediaQueryList | null = null
    const onDprChange = () => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, CAMERA_CONFIG.maxPixelRatio))
      subscribeDprChange()
    }
    function subscribeDprChange() {
      dprMediaQuery?.removeEventListener("change", onDprChange)
      dprMediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      dprMediaQuery.addEventListener("change", onDprChange)
    }
    subscribeDprChange()
    host.appendChild(renderer.domElement)
    renderer.domElement.style.width = "100%"
    renderer.domElement.style.height = immersive ? "100%" : `${CAMERA_CONFIG.nonImmersiveHeightPx}px`
    renderer.domElement.style.display = "block"
    renderer.domElement.style.borderRadius = immersive ? "0" : "var(--radius)"
    renderer.domElement.style.cursor = "grab"
    // Touch drags orbit / pinch the camera; without this the browser claims
    // them for scrolling and fires pointercancel mid-gesture.
    renderer.domElement.style.touchAction = "none"
    renderer.domElement.setAttribute("aria-label", "Interactive portfolio fish tank")
    renderer.domElement.setAttribute("aria-keyshortcuts", "F")
    // Keyboard-focusable so the double-click "drop food" action (below) has
    // an equivalent for keyboard-only visitors — otherwise it's mouse-only.
    renderer.domElement.setAttribute("role", "application")
    renderer.domElement.tabIndex = 0
    const canvasEl = renderer.domElement
    let disposed = false

    const tank = new THREE.Group()
    scene.add(tank)

    canvasEl.dataset.tankTier = quality.tier
    // Water, light, seabed, plants and schools of the current environment.
    const world = new TankWorld(
      {
        renderer,
        scene,
        tier,
        shadow: quality.shadowMapSize,
        still: quality.timeScale === 0,
        factory: assetFactory,
        onState: ({ environment: id, ready }) => {
          canvasEl.dataset.tankEnv = id
          canvasEl.dataset.tankScenery = ready ? "ready" : "growing"
        },
      },
      environmentRef.current,
      palette.phase,
    )
    world.setRoom(palette.roomTop, palette.roomLow)

    // 3D Holographic Reticle for Focused Fish
    const holoReticle = createHoloReticle()
    holoReticle.group.name = "holo_reticle"
    tank.add(holoReticle.group)

    // Architecture hologram — replaces the reticle once a specimen is locked.
    // Nodes stay wordless: the dossier already carries the metrics and tags, so
    // labelling them again just stacks text over the specimen.
    const hologram = createArchHologram(palette.cyan)
    hologram.group.name = "arch_hologram"
    tank.add(hologram.group)

    // Interactive Giant Predator Cat Mascot perched on the rim
    const cat = new TankCat(world.water)
    const catParts = cat.parts
    cat.group.position.set(CAT_X, WATER_Y, CAT_Z)
    cat.group.rotation.y = CAT_CONFIG.rotationYOffset
    scene.add(cat.group)
    canvasEl.dataset.tankCat = "growing"
    void assetFactory
      .get("cat", {})
      .then((meshes) => {
        if (disposed) return
        cat.attach(meshes)
        canvasEl.dataset.tankCat = "ready"
      })
      .catch((e: unknown) => console.warn("[aquarium] cat build failed", e))

    const catAnimState = createCatAnimationState()
    let catTriggerSwat = false
    let catTriggerPet = false

    const sprite = buildPointSprite(PARTICLE_CONFIG.spriteSize)
    // Bioluminescent fish wake trails — same quality-tier split as the minnow field.
    const wakeCount = quality.tier === "high" ? WAKE_CONFIG.countHigh : WAKE_CONFIG.countLow
    const wakePool = new WakeTrailPool(wakeCount)
    const wakeGeo = new THREE.BufferGeometry()
    const wakePos = new Float32Array(wakeCount * 3)
    const wakeColors = new Float32Array(wakeCount * 3)
    for (let i = 0; i < wakeCount; i++) {
      wakePos[i * 3 + 1] = WAKE_CONFIG.initY
      wakeColors[i * 3] = WAKE_CONFIG.initColor.r
      wakeColors[i * 3 + 1] = WAKE_CONFIG.initColor.g
      wakeColors[i * 3 + 2] = WAKE_CONFIG.initColor.b
    }
    wakeGeo.setAttribute("position", new THREE.BufferAttribute(wakePos, 3))
    wakeGeo.setAttribute("color", new THREE.BufferAttribute(wakeColors, 3))
    const wakeMat = new THREE.PointsMaterial({
      size: WAKE_CONFIG.pointSize,
      map: sprite || undefined,
      transparent: true,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0,
    })
    const wakePoints = new THREE.Points(wakeGeo, wakeMat)
    tank.add(wakePoints)

    // Interactive Shockwave Ripples — pre-allocated 5-slot ring pool
    interface Shockwave {
      mesh: THREE.Mesh
      x: number
      z: number
      r: number
      maxR: number
      opacity: number
      active: boolean
    }
    const SHOCKWAVE_POOL_SIZE = SHOCKWAVE_CONFIG.poolSize
    const shockwavePool: Shockwave[] = []
    let nextShockwaveIdx = 0

    const shockRingGeo = new THREE.RingGeometry(
      SHOCKWAVE_CONFIG.ringInnerRadius,
      SHOCKWAVE_CONFIG.ringOuterRadius,
      SHOCKWAVE_CONFIG.ringSegments,
    )
    shockRingGeo.rotateX(-Math.PI / 2)
    const shockMat = new THREE.MeshBasicMaterial({
      color: palette.cyan,
      transparent: true,
      opacity: SHOCKWAVE_CONFIG.baseOpacity,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })

    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      const ring = new THREE.Mesh(shockRingGeo, shockMat.clone())
      ring.visible = false
      tank.add(ring)
      shockwavePool.push({
        mesh: ring,
        x: 0,
        z: 0,
        r: SHOCKWAVE_CONFIG.initR,
        maxR: SHOCKWAVE_CONFIG.maxR,
        opacity: SHOCKWAVE_CONFIG.spawnOpacity,
        active: false,
      })
    }

    function spawnShockwave(x: number, z: number) {
      const sw = shockwavePool[nextShockwaveIdx % SHOCKWAVE_POOL_SIZE]!
      nextShockwaveIdx++
      sw.x = x
      sw.z = z
      sw.r = SHOCKWAVE_CONFIG.initR
      sw.maxR = SHOCKWAVE_CONFIG.maxR
      sw.opacity = SHOCKWAVE_CONFIG.spawnOpacity
      sw.active = true
      sw.mesh.position.set(x, world.groundAt(x, z) + SHOCKWAVE_CONFIG.floorOffset, z)
      sw.mesh.scale.set(1, 1, 1)
      ;(sw.mesh.material as THREE.MeshBasicMaterial).opacity = sw.opacity
      sw.mesh.visible = true
    }

    // Build fish meshes and find their tags (drawn by FishTags below)
    const fishObjs: Array<{
      mesh: THREE.Group
      data: FishSpecimenInput
      hero: Hero
      tag: FishTag | null
    }> = []
    const tagEls = new Map([...host.querySelectorAll<HTMLElement>(".ft-tag")].map((el) => [el.dataset.slug, el]))

    canvasEl.dataset.tankHeroes = "0"
    canvasEl.dataset.tankReady = fish.length ? "false" : "true"
    let heroesDone = 0
    for (const specimen of fish) {
      const hero = new Hero(heroSpecies(specimen.species))
      hero.group.userData = { slug: specimen.slug, data: specimen }
      tank.add(hero.group)
      void assetFactory
        .get("creature", { id: hero.species, tier, skin: tier ? [1024, 512] : [512, 256] })
        .then((asset) => {
          if (disposed) return
          hero.attach(asset, world.water, world.anisotropy)
          canvasEl.dataset.tankHeroes = String(Number(canvasEl.dataset.tankHeroes) + 1)
        })
        .catch((e: unknown) => console.warn("[aquarium] fish build failed", e))
        .finally(() => {
          heroesDone++
          canvasEl.dataset.tankReady = heroesDone >= fish.length ? "true" : "false"
        })

      const el = tagEls.get(specimen.slug)
      // The element may outlive the scene that last set it.
      if (el) el.dataset.level = "0"
      fishObjs.push({
        mesh: hero.group,
        data: specimen,
        hero,
        tag: el ? { el, sizes: measureTag(el), level: 0, rect: null } : null,
      })
    }
    // The words change size when the font arrives or a chat patch rewrites a number.
    const wordsObserver = new ResizeObserver((entries) => {
      const changed = new Set(entries.map((e) => e.target.closest(".ft-tag")))
      for (const { tag } of fishObjs) if (tag && changed.has(tag.el)) tag.sizes = measureTag(tag.el)
    })
    for (const { tag } of fishObjs) {
      const words = tag?.el.querySelector(".ft-tag-words")
      if (words) wordsObserver.observe(words)
    }

    // Deferred / live palette resample. Circadian changes call this in-place
    // so the scene is not torn down when day/night mode flips.
    const applyPalette = (mode: CircadianMode) => {
      const nextPhase = resolveCircadianPhase(new Date(), mode)
      palette = resolveTankThemePalette(nextPhase)
      faunaScale = palette.faunaTimeScale
      world.setRoom(palette.roomTop, palette.roomLow)
      world.show(environmentRef.current, palette.phase)
      for (const sw of shockwavePool) {
        ;(sw.mesh.material as THREE.MeshBasicMaterial).color.set(palette.cyan)
      }
    }
    applyPaletteRef.current = applyPalette
    let paletteFrame = requestAnimationFrame(() => applyPalette(circadianRef.current))

    // Post chain: scene + light beams + lens → bloom → wobble → output
    // (see fish/postprocessing/tankComposer.ts).
    const composer = createTankComposer(renderer, scene, camera, world.water, {
      width: host.clientWidth || CAMERA_CONFIG.immersiveFallbackWidth,
      height: host.clientHeight || CAMERA_CONFIG.nonImmersiveHeightPx,
      octaves: quality.octaves,
      high: tier === 1,
      wobble: quality.wobble,
    })

    const cachedRect = { left: 0, top: 0, width: 1, height: 1 }
    function updateCachedRect() {
      const r = renderer.domElement.getBoundingClientRect()
      cachedRect.left = r.left
      cachedRect.top = r.top
      cachedRect.width = r.width
      cachedRect.height = r.height
    }

    // Resize observer
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver((entries) => {
            for (const entry of entries) {
              const w = entry.contentRect.width || CAMERA_CONFIG.immersiveFallbackWidth
              const h = immersive
                ? entry.contentRect.height || CAMERA_CONFIG.immersiveFallbackHeight
                : CAMERA_CONFIG.nonImmersiveHeightPx
              camera.aspect = w / h
              camera.updateProjectionMatrix()
              renderer.setSize(w, h)
              composer.setSize(w, h)
              world.setPixelHeight(composer.pixelHeight())
            }
            updateCachedRect()
          })
        : null
    ro?.observe(host)

    // Bind audio synthesizer
    fishAudio.bindToBus()

    // Food pellets system
    const foodGroup = new THREE.Group()
    tank.add(foodGroup)
    const pelletGeo = new THREE.SphereGeometry(
      PELLET_CONFIG.geoRadius,
      PELLET_CONFIG.geoWidthSegments,
      PELLET_CONFIG.geoHeightSegments,
    )
    const pelletMat = new THREE.MeshStandardMaterial({
      color: palette.accent,
      emissive: palette.accent,
      emissiveIntensity: PELLET_CONFIG.emissiveIntensity,
      roughness: PELLET_CONFIG.roughness,
    })

    interface LivePellet {
      id: string
      mesh: THREE.Mesh
      x: number
      y: number
      z: number
      vy: number
      active: boolean
      age: number
    }
    const livePellets: LivePellet[] = []
    /**
     * Per-fish behaviour states (fish/fishBehavior.ts), keyed by slug. The
     * parametric orbit is only the resting state; this map is what lets a fish
     * leave it to chase a pellet and then settle back onto it.
     */
    const behaviors = new Map<string, FishBehaviorState>()
    /**
     * Integrated bodies (fish/fishLocomotion.ts), keyed by slug. `computeFishPose`
     * feeds these as a *target*; what the mesh actually gets is the body that
     * chased it, which is what keeps every transition continuous.
     */
    const bodies = new Map<string, SwimBody>()
    /** Scratch target + steering bias, reused every fish, every frame. */
    const _swimTarget: Vec3 = { x: 0, y: 0, z: 0 }
    const _swimBias: Vec3 = { x: 0, y: 0, z: 0 }
    const SWIM_MIN = { x: -TANK_HALF_W + 1, y: SWIM_Y_MIN, z: -TANK_HALF_D + 1 }
    const SWIM_MAX = { x: TANK_HALF_W - 1, y: SWIM_Y_MAX, z: TANK_HALF_D - 1 }

    function spawnFood(pos?: { x?: number; y?: number; z?: number }) {
      if (livePellets.length > PELLET_CONFIG.maxLive) {
        const old = livePellets.shift()
        if (old) {
          foodGroup.remove(old.mesh)
        }
      }
      const pellet = new THREE.Mesh(pelletGeo, pelletMat)
      const px = pos?.x ?? (Math.random() - 0.5) * (TANK_HALF_W * PELLET_CONFIG.spawnSpreadXFrac)
      const py = pos?.y ?? (WATER_Y - PELLET_CONFIG.spawnYOffset)
      const pz = pos?.z ?? (Math.random() - 0.5) * (TANK_HALF_D * PELLET_CONFIG.spawnSpreadZFrac)
      pellet.position.set(px, py, pz)
      foodGroup.add(pellet)

      livePellets.push({
        id: `pellet-${Date.now()}-${Math.random()}`,
        mesh: pellet,
        x: px,
        y: py,
        z: pz,
        vy: -PELLET_CONFIG.fallSpeedBase - Math.random() * PELLET_CONFIG.fallSpeedRand,
        active: true,
        age: 0,
      })
    }

    const onDropFood = (pos: { x?: number; y?: number; z?: number }) => {
      spawnFood(pos)
    }
    fishBus.on("feed:drop", onDropFood)

    // Interaction handlers
    // Pointer intent drives the curious/flee boids term (fish/cursorIntent.ts).
    const cursorTracker = createCursorTracker(performance.now())
    let cursorIntent: CursorIntent = "idle"
    const pointer = new THREE.Vector2(RAYCAST_CONFIG.pointerSentinel, RAYCAST_CONFIG.pointerSentinel)
    const raycaster = new THREE.Raycaster()
    const cursor3D = new THREE.Vector3()
    const vCursor = new THREE.Vector3()
    const catCursor = new THREE.Vector3()
    const catGazeNormal = new THREE.Vector3()
    const catGazePlane = new THREE.Plane()
    let hasCursor3D = false
    /** A mouse is over the water, not over a control. */
    let pointing = false
    let hasPointer = false

    function updateCursorRaycast() {
      if (!hasPointer) {
        hasCursor3D = false
        return
      }
      vCursor.set(pointer.x, pointer.y, RAYCAST_CONFIG.unprojectZ).unproject(camera)
      const dx = vCursor.x - camera.position.x
      const dy = vCursor.y - camera.position.y
      const dz = vCursor.z - camera.position.z
      const len = Math.hypot(dx, dy, dz) || 1
      const dirZ = dz / len
      const prog = clamp(progRef.current, 0, 1)
      if (Math.abs(dirZ) > RAYCAST_CONFIG.dirZEpsilon) {
        const targetPlaneZ = isSubmerged(prog) ? 0 : TANK_HALF_D * RAYCAST_CONFIG.surfacePickPlaneFrac
        const dist = (targetPlaneZ - camera.position.z) / dirZ
        cursor3D.set(
          camera.position.x + (dx / len) * dist,
          camera.position.y + (dy / len) * dist,
          camera.position.z + (dz / len) * dist,
        )
        hasCursor3D = true
      } else {
        cursor3D.set(
          camera.position.x + dx * RAYCAST_CONFIG.fallbackRayLength,
          camera.position.y + dy * RAYCAST_CONFIG.fallbackRayLength,
          camera.position.z + dz * RAYCAST_CONFIG.fallbackRayLength,
        )
        hasCursor3D = true
      }
    }
    const clock = new THREE.Clock()
    let raf = 0
    let selected: THREE.Group | null = null
    let hologramSlug: string | null = null
    const lastAnchor: { x: number; y: number; r: number } = {
      x: ANCHOR_CONFIG.sentinel,
      y: ANCHOR_CONFIG.sentinel,
      r: ANCHOR_CONFIG.sentinel,
    }
    let lastAudioAt = -1
    let lastImmersion = -1
    let lastSonarAt = -1
    const sonarSourcesBuffer: SonarSource[] = []
    const sonarBlipsBuffer: SonarBlip[] = []

    const initialTarget = stageOrbitTarget(progRef.current)
    const orbit = {
      yaw: 0,
      yawT: 0,
      pitch: DEFAULT_PITCH,
      pitchT: DEFAULT_PITCH,
      radius: SURFACE_RADIUS,
      radiusT: SURFACE_RADIUS,
      target: new THREE.Vector3(initialTarget.x, initialTarget.y, initialTarget.z),
      targetT: new THREE.Vector3(initialTarget.x, initialTarget.y, initialTarget.z),
      dragging: false,
      lx: 0,
      ly: 0,
      moved: 0,
      prevProg: progRef.current,
    }

    /** The project under the pointer: its tag first, then the fish itself. */
    function tagAtPointer(): THREE.Group | null {
      const x = (pointer.x * 0.5 + 0.5) * cachedRect.width
      const y = (-pointer.y * 0.5 + 0.5) * cachedRect.height
      return fishObjs.find(({ tag }) => tag?.rect && x >= tag.rect.left && x <= tag.rect.right && y >= tag.rect.top && y <= tag.rect.bottom)?.mesh ?? null
    }

    /** A tag first, then the fish itself. */
    function projectAtPointer(): THREE.Group | null {
      const tagged = tagAtPointer()
      if (tagged) return tagged
      raycaster.setFromCamera(pointer, camera)
      let obj: THREE.Object3D | null = raycaster.intersectObjects(fishObjs.map((o) => o.mesh), true)[0]?.object ?? null
      while (obj && !obj.userData?.slug) obj = obj.parent
      return obj as THREE.Group | null
    }

    function catchFish(group: THREE.Group) {
      const slug = group.userData?.slug as string | undefined
      if (!slug) return
      fishBus.emit("fish:pick", { slug })
    }

    function release() {
      fishBus.emit("fish:release")
    }

    // --- Touch: pinch-to-zoom and double-tap feed (math in fish/touchGestures.ts) ---
    const touches = new Map<number, { x: number; y: number }>()
    let pinch: { startDist: number; startRadius: number } | null = null
    let lastTap: TapSample | null = null
    /** Last double-tap feed, so a browser-synthesised dblclick doesn't feed twice. */
    let lastTouchFeedAt = -Infinity

    function setPointerFromEvent(e: MouseEvent) {
      updateCachedRect()
      const rect = cachedRect
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      hasPointer = true
    }

    function zoomAllowed(): boolean {
      // Same gate as the wheel: no zoom mid-dive, none while a fish is held.
      if (progRef.current > CAMERA_CONFIG.surfaceReturnThreshold && !isSubmerged(progRef.current)) return false
      return !selected
    }

    function onPointerDown(e: PointerEvent) {
      if (e.pointerType === "touch") {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
        // A tap fires no pointermove first; aim the raycast at the finger.
        setPointerFromEvent(e)
        updateCursorRaycast()
        if (touches.size >= 2) {
          const [a, b] = [...touches.values()]
          pinch = { startDist: pointerDistance(a, b), startRadius: orbit.radiusT }
          orbit.dragging = false
          // A pinch is never a click or a tap.
          orbit.moved = Number.MAX_SAFE_INTEGER
          return
        }
      }
      orbit.dragging = true
      orbit.moved = 0
      orbit.lx = e.clientX
      orbit.ly = e.clientY
      renderer.domElement.style.cursor = "grabbing"
      try {
        renderer.domElement.setPointerCapture?.(e.pointerId)
      } catch {
        /* ignore */
      }
    }

    function onPointerUp(e: PointerEvent) {
      if (e.pointerType === "touch") {
        // Already handled: a lifted finger's pointerleave follows its
        // pointerup. Re-running here would clear orbit.dragging and undo the
        // pinch hand-off just set up for the finger still down.
        if (!touches.has(e.pointerId)) return
        touches.delete(e.pointerId)
        const wasPinching = pinch !== null
        if (touches.size < 2) pinch = null
        // Lifting one finger of a pinch hands the gesture to the other finger:
        // keep orbiting from where it is now (orbit.moved is still past the
        // tap tolerance from the pinch, so this never counts as a tap).
        if (wasPinching && touches.size === 1) {
          const [rest] = [...touches.values()]
          orbit.dragging = true
          orbit.lx = rest.x
          orbit.ly = rest.y
          try {
            renderer.domElement.releasePointerCapture?.(e.pointerId)
          } catch {
            /* ignore */
          }
          return
        }
        // pointerleave follows pointerup for touch; only count the real lift.
        if (e.type === "pointerup" && touches.size === 0) {
          if (orbit.moved <= CAMERA_CONFIG.clickDragTolerancePx) {
            const tap: TapSample = { x: e.clientX, y: e.clientY, t: performance.now() }
            if (isDoubleTap(lastTap, tap)) {
              lastTap = null
              setPointerFromEvent(e)
              updateCursorRaycast()
              feedAtCursor()
              lastTouchFeedAt = tap.t
            } else {
              lastTap = tap
            }
          } else {
            lastTap = null
          }
        }
      }
      orbit.dragging = false
      renderer.domElement.style.cursor = "grab"
      try {
        renderer.domElement.releasePointerCapture?.(e.pointerId)
      } catch {
        /* ignore */
      }
    }

    function onPointerMove(e: PointerEvent) {
      const rect = cachedRect
      const nextIntent = cursorTracker.sample(e.clientX, e.clientY, performance.now())
      if (isFleeOnset(cursorIntent, nextIntent)) {
        // One startle cue per scatter, not one per frame of fast movement.
        fishBus.emit("audio:fx", { type: "bubble" })
      }
      cursorIntent = nextIntent
      // A finger has nothing to point with between taps.
      pointing = e.pointerType !== "touch" && e.target === canvasEl
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      hasPointer = true

      if (e.pointerType === "touch" && touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (pinch && touches.size >= 2) {
          if (zoomAllowed()) {
            const [a, b] = [...touches.values()]
            orbit.radiusT = pinchRadius(
              pinch.startRadius,
              pinch.startDist,
              pointerDistance(a, b),
              isSubmerged(progRef.current) ? MIN_ORBIT_RADIUS : CAMERA_CONFIG.surfaceMinRadius,
              MAX_ORBIT_RADIUS,
            )
          }
          return
        }
      }

      if (orbit.dragging && !selected) {
        const dx = e.clientX - orbit.lx
        const dy = e.clientY - orbit.ly
        orbit.lx = e.clientX
        orbit.ly = e.clientY
        orbit.moved += Math.abs(dx) + Math.abs(dy)
        orbit.yawT -= dx * CAMERA_CONFIG.dragYawSensitivity
        orbit.pitchT = clamp(orbit.pitchT + dy * CAMERA_CONFIG.dragPitchSensitivity, MIN_PITCH, MAX_PITCH)
      }

      updateCursorRaycast()

      // Check hover on giant cat
      if (catParts && !selected && !orbit.dragging) {
        raycaster.setFromCamera(pointer, camera)
        const catHits = raycaster.intersectObjects([catParts.hitBox], false)
        if (catHits.length > 0) {
          renderer.domElement.style.cursor = "pointer"
        }
      }
    }

    function onWheel(e: WheelEvent) {
      if (progRef.current > CAMERA_CONFIG.surfaceReturnThreshold && !isSubmerged(progRef.current)) return
      // At the surface only a wheel over the cat zooms. Anywhere else the
      // event bubbles to FishTankStage, which turns a scroll down into a dive.
      if (!isSubmerged(progRef.current)) {
        if (!catParts) return
        setPointerFromEvent(e)
        raycaster.setFromCamera(pointer, camera)
        if (raycaster.intersectObjects([catParts.hitBox], false).length === 0) return
      }
      e.preventDefault()
      e.stopPropagation()
      if (selected) return
      orbit.radiusT = clamp(
        orbit.radiusT + e.deltaY * CAMERA_CONFIG.wheelZoomSensitivity,
        isSubmerged(progRef.current) ? MIN_ORBIT_RADIUS : CAMERA_CONFIG.surfaceMinRadius,
        MAX_ORBIT_RADIUS,
      )
    }

    function onClick() {
      if (orbit.moved > CAMERA_CONFIG.clickDragTolerancePx) return
      raycaster.setFromCamera(pointer, camera)

      // Click on the cat, unless a tag floats in front of it
      if (catParts && !tagAtPointer()) {
        const catHits = raycaster.intersectObjects([catParts.hitBox], false)
        if (catHits.length > 0) {
          catTriggerPet = true
          fishBus.emit("audio:fx", { type: "chime", at: { x: CAT_X, y: WATER_Y, z: CAT_Z } })
          return
        }
      }

      const project = projectAtPointer()
      if (project) {
        catchFish(project)
        return
      }
      if (!isSubmerged(progRef.current)) {
        catTriggerSwat = true
        return
      }
      if (selected) {
        release()
      } else if (hasCursor3D) {
        spawnShockwave(cursor3D.x, cursor3D.z)
        fishBus.emit("audio:fx", { type: "bubble" })
      }
    }

    function onDblClick() {
      // Touch double-tap already fed; mobile browsers may also synthesise dblclick.
      if (performance.now() - lastTouchFeedAt < 600) return
      feedAtCursor()
    }

    function feedAtCursor() {
      if (!isSubmerged(progRef.current)) return
      if (hasCursor3D) {
        spawnFood({
          x: cursor3D.x,
          y: Math.min(WATER_Y - PELLET_CONFIG.spawnYOffset, cursor3D.y + PELLET_CONFIG.dropHeightAboveCursor),
          z: cursor3D.z,
        })
      } else {
        spawnFood()
      }
      fishBus.emit("audio:fx", { type: "bubble" })
    }

    function onPointerLeave() {
      pointing = false
      hasCursor3D = false
      hasPointer = false
    }

    renderer.domElement.addEventListener("pointerdown", onPointerDown)
    renderer.domElement.addEventListener("pointerup", onPointerUp)
    renderer.domElement.addEventListener("pointerleave", onPointerUp)
    renderer.domElement.addEventListener("pointercancel", onPointerUp)
    window.addEventListener("pointerleave", onPointerLeave)
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("scroll", updateCachedRect, { passive: true })
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false })
    renderer.domElement.addEventListener("click", onClick)
    renderer.domElement.addEventListener("dblclick", onDblClick)

    const _v = new THREE.Vector3()
    const _v2 = new THREE.Vector3()
    /** Listener up-vector — the camera never rolls, so this is constant. */
    const WORLD_UP = new THREE.Vector3(0, 1, 0)

    let shaderTime = 0
    const software = isSoftwareGl(glName(renderer.getContext()))
    const renderScale = createRenderScale(software)
    canvasEl.dataset.tankScale = "1"
    let schoolTime = 0
    const tags: TagBox[] = []
    const tagged: FishTag[] = []
    let pointedAt: THREE.Group | null = null
    let hoverDue = 0
    let controls: Rect[] = []
    let controlsDue = 0

    /** What the pointer is on, a few times a second: a ray through eight animals is not free. */
    function updatePointedAt(now: number) {
      if (now < hoverDue) return
      hoverDue = now + LABEL_CONFIG.hoverEverySec
      const next = pointing && !orbit.dragging && !selected && isSubmerged(progRef.current) ? projectAtPointer() : null
      if (next !== pointedAt && !orbit.dragging) canvasEl.style.cursor = next ? "pointer" : "grab"
      pointedAt = next
    }

    function updateControls(now: number) {
      if (now < controlsDue) return
      controlsDue = now + LABEL_CONFIG.controlsEverySec
      const at = host.getBoundingClientRect()
      controls = [...(host.closest(".ft-stage")?.querySelectorAll(LABEL_CONFIG.controls) ?? [])].map((el) => {
        const b = el.getBoundingClientRect()
        return { left: b.left - at.left, top: b.top - at.top, right: b.right - at.left, bottom: b.bottom - at.top }
      })
    }

    function setTag(tag: FishTag, level: TagLevel, box: TagBox | null) {
      tag.rect = box && tagRect(box, level)
      if (box && tag.rect) tag.el.style.transform = `translate3d(${box.x.toFixed(1)}px, ${tag.rect.top.toFixed(1)}px, 0)`
      if (level === tag.level) return
      tag.level = level
      tag.el.dataset.level = String(level)
    }
    const shades: Array<[number, number, number, number]> = []
    const threats: Threat[] = []

    function animate() {
      if (disposed) return
      raf = requestAnimationFrame(animate)
      const elapsed = clock.getDelta()
      const dt = Math.min(POST_CONFIG.dtClampSec, elapsed)
      // Building the scene stalls frames too; judge the GPU once it stands.
      const nextStep = (software || canvasEl.dataset.tankScenery === "ready") && !document.hidden ? renderScale.sample(elapsed) : null
      if (nextStep) {
        if (nextStep.plain) for (const part of [composer, world]) part.simplify()
        composer.setScale(nextStep.scale)
        world.setPixelHeight(composer.pixelHeight())
        canvasEl.dataset.tankScale = `${nextStep.scale}${nextStep.plain ? " plain" : ""}`
      }
      const t = clock.elapsedTime
      // Shader clock — advanced by clamped frame deltas and frozen at 0 for
      // prefers-reduced-motion, preventing multi-second snaps when returning from a frozen tab.
      shaderTime += dt * quality.timeScale
      const st = shaderTime
      const prog = clamp(progRef.current, 0, 1)

      // Camera reset on surface return
      if (
        orbit.prevProg > CAMERA_CONFIG.surfaceReturnThreshold &&
        prog <= CAMERA_CONFIG.surfaceReturnThreshold &&
        !selected
      ) {
        orbit.yawT = 0
        orbit.pitchT = DEFAULT_PITCH
        orbit.radiusT = SURFACE_RADIUS
      }
      orbit.prevProg = prog

      const want = focusedRef.current
      if (want) {
        const match = fishObjs.find((o) => o.data.slug === want)
        if (match && selected !== match.mesh) selected = match.mesh
      } else if (selected && !want) {
        selected = null
        if (prog >= CAMERA_CONFIG.submergedThreshold) {
          orbit.radiusT = SUBMERGED_RADIUS
        }
      }

      const w = host.clientWidth || CAMERA_CONFIG.immersiveFallbackWidth
      const h = immersive ? host.clientHeight || CAMERA_CONFIG.immersiveFallbackHeight : CAMERA_CONFIG.nonImmersiveHeightPx
      const view: Rect = { left: 0, top: 0, right: w, bottom: h }

      if (selected) {
        const sel = selected.userData.data as FishSpecimenInput
        orbit.radiusT = FOCUS_STANDOFF_BASE + clamp01(sel?.size ?? 0.5) * FOCUS_STANDOFF_SCALE
        const sideOffset = w > CAMERA_CONFIG.dossierSideOffsetBreakpointPx ? CAMERA_CONFIG.dossierSideOffset : 0
        orbit.targetT.set(
          selected.position.x + Math.cos(orbit.yaw) * sideOffset,
          selected.position.y,
          selected.position.z - Math.sin(orbit.yaw) * sideOffset,
        )
      } else {
        const st = stageOrbitTarget(prog)
        const lockedDepth = depthFocusRef.current
        // A bathymetry lock overrides the dive target height only — yaw, radius
        // and X framing stay wherever the visitor left them.
        orbit.targetT.set(
          st.x,
          lockedDepth == null ? st.y : worldYForDepth(lockedDepth),
          st.z,
        )
        const stageRadius = SUBMERGED_RADIUS + (1 - prog) * (SURFACE_RADIUS - SUBMERGED_RADIUS)
        if (prog > CAMERA_CONFIG.surfaceReturnThreshold && prog < CAMERA_CONFIG.submergedThreshold) {
          orbit.radiusT = stageRadius
        } else {
          orbit.radiusT = clamp(orbit.radiusT, MIN_ORBIT_RADIUS, MAX_ORBIT_RADIUS)
        }
      }

      const distToTarget = orbit.target.distanceTo(orbit.targetT)
      if (selected || distToTarget > CAMERA_CONFIG.targetSnapDistance) {
        orbit.target.lerp(orbit.targetT, TARGET_LERP_SPEED)
      } else {
        orbit.target.copy(orbit.targetT)
      }
      orbit.yaw += (orbit.yawT - orbit.yaw) * ORBIT_LERP_SPEED
      orbit.pitch += (orbit.pitchT - orbit.pitch) * ORBIT_LERP_SPEED
      orbit.radius += (orbit.radiusT - orbit.radius) * RADIUS_LERP_SPEED

      const drift =
        orbit.dragging || selected ? 0 : Math.sin(t * CAMERA_CONFIG.idleDriftFreq) * CAMERA_CONFIG.idleDriftAmp
      const yaw = orbit.yaw + drift
      const divePitchArc =
        !selected && prog > CAMERA_CONFIG.diveArcStart && prog < CAMERA_CONFIG.diveArcEnd
          ? Math.sin(prog * Math.PI) * DIVE_PITCH_ARC
          : 0
      const pitch = clamp(orbit.pitch + divePitchArc, MIN_PITCH, MAX_PITCH)
      camera.position.set(
        orbit.target.x + Math.sin(yaw) * Math.cos(pitch) * orbit.radius,
        orbit.target.y + Math.sin(pitch) * orbit.radius,
        orbit.target.z + Math.cos(yaw) * Math.cos(pitch) * orbit.radius,
      )
      camera.lookAt(orbit.target)
      // Keep the face in the free part of the viewport at every zoom distance.
      // Fade the surface composition away during the dive and for fish focus.
      const surfaceFrame = immersive && !selected ? 1 - prog : 0
      const wideSurface = w > CAMERA_CONFIG.dossierSideOffsetBreakpointPx
      camera.zoom = wideSurface ? 1 : 1 + (CAMERA_CONFIG.portraitSurfaceZoom - 1) * surfaceFrame
      camera.setViewOffset(w, h, wideSurface ? -w * 0.18 * surfaceFrame : 0,
        (wideSurface ? 0.12 : 0.25) * h * surfaceFrame, w, h)

      // Recalculate 3D cursor unprojection on camera orbit/pan/dive.
      updateCursorRaycast()

      // Bind the Web Audio listener to the camera (~15Hz is plenty for HRTF)
      // and sweep the waterline filter with how deep the camera actually is.
      if (t - lastAudioAt > CAMERA_CONFIG.audioUpdateIntervalSec) {
        lastAudioAt = t
        _v.copy(orbit.target).sub(camera.position).normalize()
        fishAudio.setListenerPose(camera.position, _v, WORLD_UP)
        const immersion = clamp((WATER_Y - camera.position.y) / CAMERA_CONFIG.immersionDepthDivisor, 0, 1)
        if (Math.abs(immersion - lastImmersion) > CAMERA_CONFIG.immersionEpsilon) {
          lastImmersion = immersion
          fishAudio.setImmersion(immersion)
        }
      }

      // Pointer speed decays between move events so one flick does not pin flee.
      cursorIntent = cursorTracker.tick(performance.now())

      // Giant Cat Mascot Gaze-Tracking & Hunting AI Animation
      let catTargetPos: Vec3 | null = null
      let catIsHunting = false

      if (hasCursor3D) {
        catTargetPos = {
          x: cursor3D.x,
          y: cursor3D.y,
          z: cursor3D.z,
        }
        const distToCat = Math.hypot(cursor3D.x - CAT_X, cursor3D.y - WATER_Y, cursor3D.z - CAT_Z)
        catIsHunting = cursorIntent === "flee" && distToCat < CAT_CONFIG.huntCursorDistance
        if (prog <= CAMERA_CONFIG.surfaceReturnThreshold) {
          // A plane in front of the face keeps mouse up/down and left/right
          // intuitive when the camera zooms or orbits. Fish keep their water pick plane.
          catCursor.set(CAT_FACE.x, CAT_FACE.y, CAT_FACE.z)
          catGazeNormal.subVectors(camera.position, catCursor).normalize()
          catGazePlane.set(catGazeNormal, -catGazeNormal.dot(catCursor) - 16)
          raycaster.setFromCamera(pointer, camera)
          if (raycaster.ray.intersectPlane(catGazePlane, catCursor)) catTargetPos = catCursor
        }
      } else if (selected) {
        catTargetPos = {
          x: selected.position.x,
          y: selected.position.y,
          z: selected.position.z,
        }
        catIsHunting = true
      } else {
        // Track closest fish or fish near surface
        let closestDistSq = Infinity
        let closestFishPos: Vec3 | null = null
        const catWorldPos = { x: CAT_X, y: WATER_Y, z: CAT_Z }

        for (const f of fishObjs) {
          const fx = f.mesh.position.x - catWorldPos.x
          const fy = f.mesh.position.y - catWorldPos.y
          const fz = f.mesh.position.z - catWorldPos.z
          const dSq = fx * fx + fy * fy + fz * fz
          if (dSq < closestDistSq) {
            closestDistSq = dSq
            closestFishPos = {
              x: f.mesh.position.x,
              y: f.mesh.position.y,
              z: f.mesh.position.z,
            }
          }
        }

        if (closestFishPos && closestDistSq < CAT_CONFIG.trackDistance * CAT_CONFIG.trackDistance) {
          catTargetPos = closestFishPos
          if (
            closestDistSq < CAT_CONFIG.huntDistance * CAT_CONFIG.huntDistance &&
            closestFishPos.y > WATER_Y - CAT_CONFIG.huntYOffset
          ) {
            catIsHunting = true
            // If swimming right under the perched cat, trigger a swat strike!
            if (
              closestDistSq < CAT_CONFIG.swatDistance * CAT_CONFIG.swatDistance &&
              closestFishPos.y > WATER_Y - CAT_CONFIG.swatYOffset
            ) {
              catTriggerSwat = true
            }
          }
        }
      }

      stepCatAnimation(catParts, catAnimState, {
        t,
        dt,
        catWorldPos: { x: CAT_X, y: WATER_Y, z: CAT_Z },
        gazeOrigin: CAT_FACE,
        targetPos: catTargetPos,
        isHunting: catIsHunting,
        triggerSwat: catTriggerSwat,
        triggerPet: catTriggerPet,
        onWaterSplash: (pos) => {
          spawnShockwave(pos.x, pos.z)
          fishBus.emit("audio:fx", { type: "bubble", at: pos })
        },
      })
      catTriggerSwat = false
      catTriggerPet = false
      cat.update(catAnimState)

      // Focus visuals: the reticle marks an unlocked hover state, the
      // architecture hologram takes over once a specimen is locked.
      if (selected) {
        const selData = selected.userData.data as FishSpecimenInput | undefined
        if (hologramSlug !== selData?.slug) {
          hologramSlug = selData?.slug ?? null
          hologram.setSpecimen(selData ?? null)
        }
        holoReticle.update(t, selected.position, selData?.size ?? 0.5, true)
        hologram.update(t, selected.position, selData?.size ?? 0.5, true)
      } else {
        if (hologramSlug !== null) {
          hologramSlug = null
          hologram.setSpecimen(null)
        }
        holoReticle.update(t, _v, 1, false)
        hologram.update(t, _v, 1, false)
      }

      const focus = focusedRef.current
      const filter = filterRef.current

      // Food pellets physics & lifespan
      for (let i = livePellets.length - 1; i >= 0; i--) {
        const p = livePellets[i]
        p.age += dt
        if (!p.active) {
          p.mesh.scale.multiplyScalar(PELLET_CONFIG.shrinkRate)
          if (p.mesh.scale.x < PELLET_CONFIG.removalScaleThreshold) {
            foodGroup.remove(p.mesh)
            livePellets.splice(i, 1)
          }
          continue
        }
        p.y += p.vy * dt
        p.x += Math.sin(t * PELLET_CONFIG.swayFreq + i) * dt * PELLET_CONFIG.swayAmp
        p.mesh.position.set(p.x, p.y, p.z)

        if (p.y <= FLOOR_Y + PELLET_CONFIG.restFloorOffset || p.age > PELLET_CONFIG.maxAge) {
          p.active = false
        }
      }

      // Prepare boids agents snapshot
      const boidAgents: BoidAgent[] = fishObjs.map((o) => ({
        id: o.data.slug,
        school: o.data.school,
        position: { x: o.mesh.position.x, y: o.mesh.position.y, z: o.mesh.position.z },
        // Real velocity now that bodies are integrated — alignment used to read
        // a yaw-derived guess with a hardcoded zero Y.
        velocity: bodies.get(o.data.slug)?.velocity ?? {
          x: Math.sin(o.mesh.rotation.y) * (o.data.speed || 0.5),
          y: 0,
          z: Math.cos(o.mesh.rotation.y) * (o.data.speed || 0.5),
        },
        size: o.data.size,
        speed: o.data.speed,
      }))

      // Fish swimming & organic S-curve deformation
      for (const o of fishObjs) {
        const focused = selected === o.mesh
        const pose = computeFishPose(o.data, t, {
          focused,
          timeScale: selected ? 0.15 : 1,
        })

        // Sense the nearest pellet and test the mouth in the same pass — the
        // behaviour machine needs the distance the eat check already computes.
        let sensed: SensedFood | null = null
        let ate = false
        if (!focused && livePellets.length > 0) {
          let bestSq = SENSE_DIST * SENSE_DIST
          let best: LivePellet | null = null
          for (const p of livePellets) {
            if (!p.active) continue
            const dx = o.mesh.position.x - p.x
            const dy = o.mesh.position.y - p.y
            const dz = o.mesh.position.z - p.z
            const mouthDistSq = dx * dx + dy * dy + dz * dz
            if (!ate && mouthDistSq < PELLET_CONFIG.mouthEatRadiusMul * pose.scale) {
              p.active = false
              ate = true
              fishBus.emit("feed:eaten", { pelletId: p.id, slug: o.data.slug })
              fishBus.emit("audio:fx", {
                type: "eat",
                at: { x: p.x, y: p.y, z: p.z },
              })
              o.mesh.userData.boostGlow = PELLET_CONFIG.boostGlowOnEat
              continue
            }
            if (mouthDistSq < bestSq) {
              bestSq = mouthDistSq
              best = p
            }
          }
          if (best) {
            sensed = {
              id: best.id,
              position: { x: best.x, y: best.y, z: best.z },
              distance: Math.sqrt(bestSq),
            }
          }
        }

        const behavior = stepFishBehavior(
          behaviors.get(o.data.slug) ?? createFishBehavior(),
          { dt, focused, food: sensed, ate },
        )
        behaviors.set(o.data.slug, behavior)
        // Only chase the pellet the machine actually committed to: the nearest
        // pellet can change mid-approach, and following it blindly would make a
        // fish stutter between two falling crumbs.
        const foodTarget =
          sensed && behavior.targetId === sensed.id ? sensed.position : null
        const target = swimTarget(behavior, pose.position, foodTarget)

        // Boids steering force
        const agent = boidAgents.find((a) => a.id === o.data.slug)
        const steer =
          agent && !focused
            ? computeSteeringForce(
                agent,
                boidAgents,
                hasCursor3D ? cursor3D : null,
                livePellets,
                { cursorMode: cursorIntent },
              )
            : { x: 0, y: 0, z: 0 }

        // Apply smooth steering delta
        const steerSmooth = (o.mesh.userData.steer as Vec3 | undefined) || { x: 0, y: 0, z: 0 }
        steerSmooth.x += (steer.x - steerSmooth.x) * 0.08
        steerSmooth.y += (steer.y - steerSmooth.y) * 0.08
        steerSmooth.z += (steer.z - steerSmooth.z) * 0.08
        o.mesh.userData.steer = steerSmooth

        _swimTarget.x = target.x
        _swimTarget.y = target.y
        _swimTarget.z = target.z

        let body = bodies.get(o.data.slug)
        if (!body) {
          body = createSwimBody(pose.position, pose.yaw)
          bodies.set(o.data.slug, body)
        }
        const cruise = maxSpeedFor(o.data.speed) * behaviorTimeScale(behavior.state)
        // Shoal steering is a sideways shove on the *velocity*, not a displaced
        // target: separation flips sign as two fish pass each other, and a
        // flipping target swings across the fish and spins it. A committed hunt
        // also stops listening to the shoal.
        // 0.18 is measured, not guessed: the path and the boids are two
        // controllers steering one fish, and above ~0.2 the shoal term wins and
        // the fish wags around the compromise instead of following its path.
        const steerGain = (1 - behavior.commit * 0.75) * cruise * 0.18
        _swimBias.x = steerSmooth.x * steerGain
        _swimBias.y = steerSmooth.y * steerGain * 0.7
        _swimBias.z = steerSmooth.z * steerGain
        stepSwimBody(
          body,
          _swimTarget,
          dt,
          {
            maxSpeed: cruise,
            accel: cruise * 3.6,
            turnRate: 2.6,
            arriveRadius: 2.2,
            minSpeed: minSpeedFor(cruise),
          },
          _swimBias,
        )
        clampToBounds(body, SWIM_MIN, SWIM_MAX)

        o.mesh.position.set(body.position.x, body.position.y, body.position.z)
        o.mesh.rotation.y = body.yaw

        if (!focused) {
          const prev = o.mesh.userData.prevYaw as number | undefined
          const dYaw = prev == null ? 0 : shortestAngle(body.yaw - prev)
          o.mesh.userData.prevYaw = body.yaw
          // Bank out of the turn the body actually took, not out of the ideal
          // path heading — the two now differ, and the body is what is drawn.
          const bank = clamp((dYaw / Math.max(dt, 0.001)) * 0.16, -0.5, 0.5)
          o.mesh.rotation.z += (bank - o.mesh.rotation.z) * 0.08
          o.mesh.rotation.x = Math.sin(t * 1.4 * o.data.speed + o.data.depth * 6) * 0.06
        }

        // Glow boost decay after eating
        const boost = (o.mesh.userData.boostGlow as number | undefined) || 0
        if (boost > 0) {
          o.mesh.userData.boostGlow = Math.max(0, boost - dt * INTERACTION_CONFIG.boostDecayRate)
        }

        const lit = fishLitFactor(o.data, filter, focus)
        const scaleMul =
          (lit > 1
            ? INTERACTION_CONFIG.scaleMulHot
            : lit < INTERACTION_CONFIG.scaleMulDimThreshold
              ? INTERACTION_CONFIG.scaleMulDim
              : 1) * (1 + boost * INTERACTION_CONFIG.boostScaleMul)
        o.mesh.scale.setScalar(pose.scale * scaleMul)

        const opacityBase =
          lit < INTERACTION_CONFIG.opacityDimThreshold
            ? INTERACTION_CONFIG.opacityDimValue
            : INTERACTION_CONFIG.opacityBaseFloor + Math.min(1, lit) * INTERACTION_CONFIG.opacityLitMul
        const yawRate = shortestAngle(body.yaw - ((o.mesh.userData.heroYaw as number | undefined) ?? body.yaw)) / Math.max(dt, 0.001)
        o.mesh.userData.heroYaw = body.yaw
        o.hero.update({
          dt,
          effort: Math.min(2, bodySpeed(body) / (cruise || 1)),
          turn: focused ? 0 : yawRate,
          opacity: opacityBase,
          highlight: (focused ? 0.7 : lit > 1 ? 0.35 : 0) + boost * 0.5,
        })

        _v.copy(o.mesh.position)
        _v.y -= LABEL_CONFIG.yOffsetMul * pose.scale
        _v.project(camera)
        _v2.copy(o.mesh.position).project(camera)
        const behind = _v.z > 1
        const inTank = prog > LABEL_CONFIG.diveGateProg
        // Any lock hides every name pill, the focused fish included: the
        // dossier names it, so a pill on top is just text over the specimen.
        const hiddenByLock = selected != null
        const vis =
          inTank &&
          !hiddenByLock &&
          !behind &&
          Math.abs(_v.x) < LABEL_CONFIG.ndcCullX &&
          _v.y < LABEL_CONFIG.ndcCullY &&
          _v2.y > -1 &&
          lit > LABEL_CONFIG.litVisibilityThreshold
        const { tag } = o
        if (tag && vis) {
          const x = (_v.x * 0.5 + 0.5) * w
          const under = (-_v.y * 0.5 + 0.5) * h + LABEL_CONFIG.dropPx
          const distance = camera.position.distanceTo(o.mesh.position)
          const named = lit > 1 || distance < LABEL_CONFIG.nameReach[tag.level > 1 ? 1 : 0]
          const pointed = pointedAt === o.mesh
          const want: TagLevel = pointed ? 3 : named ? 2 : 1
          const highest = (-_v2.y * 0.5 + 0.5) * h
          const tops = tag.sizes.map(([width, height]) =>
            liftTag({ left: x - width / 2, top: under, right: x + width / 2, bottom: under + height }, highest, view, controls, LABEL_CONFIG.room.grow),
          )
          tag.el.dataset.lit = String(lit > 1)
          tags.push({
            x,
            tops,
            sizes: tag.sizes,
            want,
            held: tag.level,
            // The nearest fish keeps its name; a matching one always beats a dim one.
            rank: pointed ? -Infinity : distance - lit * LABEL_CONFIG.litRankBonus - (tag.level > 1 ? LABEL_CONFIG.heldRankBonus : 0),
          })
          tagged.push(tag)
        } else if (tag) {
          setTag(tag, 0, null)
        }

        // Emit bioluminescent wake particles behind fish tail
        const isEmitting =
          Math.random() <
          WAKE_CONFIG.emissionBase + (o.data.speed || 0.5) * WAKE_CONFIG.emissionSpeedMul + boost * WAKE_CONFIG.emissionBoostMul
        if (wakeMat.opacity > 0 && isEmitting && prog > WAKE_CONFIG.emissionDiveGate) {
          const col = domainColor(o.data.species)
          wakePool.emit(
            o.mesh.position.x,
            o.mesh.position.y,
            o.mesh.position.z,
            { r: col.r ?? 0.5, g: col.g ?? 0.8, b: col.b ?? 1.0 },
            {
              size:
                (o.data.glow * WAKE_CONFIG.particleSizeGlowMul + WAKE_CONFIG.particleSizeBase) *
                (boost ? WAKE_CONFIG.particleSizeBoostMul : 1),
              maxLife: WAKE_CONFIG.maxLifeBase + boost * WAKE_CONFIG.maxLifeBoostMul,
            },
          )
        }
      }

      // Update shockwaves from pre-allocated pool
      for (let i = 0; i < shockwavePool.length; i++) {
        const sw = shockwavePool[i]!
        if (!sw.active) continue
        sw.r += dt * SHOCKWAVE_CONFIG.growthRate
        const progress = sw.r / sw.maxR
        sw.opacity = Math.max(0, (1 - progress) * SHOCKWAVE_CONFIG.fadeMul)
        sw.mesh.scale.set(sw.r, 1, sw.r)
        ;(sw.mesh.material as THREE.MeshBasicMaterial).opacity = sw.opacity
        if (progress >= 1) {
          sw.active = false
          sw.mesh.visible = false
        }
      }

      // Pack live wake particles at the front so we only draw/upload actives.
      wakePool.update(dt)
      const wp = wakeGeo.attributes.position.array as Float32Array
      const wc = wakeGeo.attributes.color.array as Float32Array
      let wakeLive = 0
      for (let i = 0; i < wakePool.particles.length; i++) {
        const p = wakePool.particles[i]
        if (p.alpha <= 0.001) continue
        wp[wakeLive * 3] = p.x
        wp[wakeLive * 3 + 1] = p.y
        wp[wakeLive * 3 + 2] = p.z
        wc[wakeLive * 3] = p.r * p.alpha
        wc[wakeLive * 3 + 1] = p.g * p.alpha
        wc[wakeLive * 3 + 2] = p.b * p.alpha
        wakeLive++
      }
      wakeGeo.setDrawRange(0, wakeLive)
      wakeGeo.attributes.position.needsUpdate = true
      wakeGeo.attributes.color.needsUpdate = true

      // Publish sonar contacts. 40 specimens at 60fps would be pure waste —
      // the radar only needs to feel live, so it runs at ~10Hz.
      if (prog > SONAR_CONFIG.diveGate && t - lastSonarAt > SONAR_CONFIG.updateIntervalSec) {
        lastSonarAt = t
        if (sonarSourcesBuffer.length !== fishObjs.length) {
          sonarSourcesBuffer.length = fishObjs.length
          for (let i = 0; i < fishObjs.length; i++) {
            sonarSourcesBuffer[i] = {
              slug: "",
              species: "",
              school: 0,
              x: 0,
              y: 0,
              z: 0,
              lit: 1,
            }
          }
        }
        for (let i = 0; i < fishObjs.length; i++) {
          const o = fishObjs[i]!
          const item = sonarSourcesBuffer[i]!
          item.slug = o.data.slug
          item.species = o.data.species
          item.school = o.data.school
          item.x = o.mesh.position.x
          item.y = o.mesh.position.y
          item.z = o.mesh.position.z
          item.lit = Math.min(1, fishLitFactor(o.data, filter, focus))
        }
        projectSonarBlips(
          sonarSourcesBuffer,
          orbit.yaw,
          { x: orbit.target.x, z: orbit.target.z },
          sonarBlipsBuffer,
        )
        fishBus.emit("tank:sonar", sonarBlipsBuffer)
      }

      // Publish dossier anchor
      if (selected) {
        _v.copy(selected.position)
        _v.project(camera)
        const ax = (_v.x * 0.5 + 0.5) * w
        const ay = (-_v.y * 0.5 + 0.5) * h
        const worldR = ANCHOR_CONFIG.worldRadiusMul * selected.scale.x
        _v2.copy(selected.position)
        _v2.y += worldR
        _v2.project(camera)
        const topY = (-_v2.y * 0.5 + 0.5) * h
        const ar = Math.max(ANCHOR_CONFIG.minRadius, Math.abs(ay - topY))
        if (
          Math.abs(ax - lastAnchor.x) > ANCHOR_CONFIG.xEpsilon ||
          Math.abs(ay - lastAnchor.y) > ANCHOR_CONFIG.yEpsilon ||
          Math.abs(ar - lastAnchor.r) > ANCHOR_CONFIG.rEpsilon
        ) {
          lastAnchor.x = ax
          lastAnchor.y = ay
          lastAnchor.r = ar
          fishBus.emit("fish:anchor", { x: ax, y: ay, r: ar, w, h })
        }
      } else if (lastAnchor.x !== ANCHOR_CONFIG.sentinel) {
        lastAnchor.x = ANCHOR_CONFIG.sentinel
        lastAnchor.y = ANCHOR_CONFIG.sentinel
        fishBus.emit("fish:anchor", null)
      }

      // Wobble ramps in as the camera sinks below the waterline and deepens
      // with dive progress.
      const submerged = clamp((WATER_Y - camera.position.y) / CAMERA_CONFIG.immersionDepthDivisor, 0, 1)
      if (tags.length) updateControls(t)
      updatePointedAt(t)
      pickLevels(tags, view, controls, LABEL_CONFIG.room).forEach((level, i) => setTag(tagged[i]!, level, tags[i]!))
      tags.length = 0
      tagged.length = 0

      shades.length = 0
      threats.length = 0
      for (const o of fishObjs) {
        const { x, y, z } = o.mesh.position
        const girth = o.hero.girth * o.mesh.scale.x
        shades.push([x, y, z, o.hero.ready ? girth : 0])
        threats.push({ x, y, z, radius: girth + 2.5 })
      }
      if (hasCursor3D && cursorIntent === "flee") threats.push({ x: cursor3D.x, y: cursor3D.y, z: cursor3D.z, radius: 9 })
      wakeMat.opacity = world.wake
      schoolTime += dt * faunaScale
      world.update({ camera, dt, elapsed, time: st, schoolTime, open: openWater(prog, camera.position.y), threats, shades })
      composer.render({
        time: st,
        wobble: submerged * (POST_CONFIG.wobbleBase + POST_CONFIG.wobbleProgMul * prog),
        focusDistance: selected ? camera.position.distanceTo(selected.position) : 0,
        mood: world.mood,
      })
    }
    animate()

    return () => {
      disposed = true
      wordsObserver.disconnect()
      cat.dispose()
      for (const o of fishObjs) o.hero.dispose()
      world.dispose()
      applyPaletteRef.current = null
      applyHighlightRef.current = null
      cancelAnimationFrame(raf)
      cancelAnimationFrame(paletteFrame)
      unsubStore()
      unsubProgress()
      fishBus.emit("fish:anchor", null)
      ro?.disconnect()
      dprMediaQuery?.removeEventListener("change", onDprChange)
      renderer.domElement.removeEventListener("pointerdown", onPointerDown)
      renderer.domElement.removeEventListener("pointerup", onPointerUp)
      renderer.domElement.removeEventListener("pointerleave", onPointerUp)
      renderer.domElement.removeEventListener("pointercancel", onPointerUp)
      window.removeEventListener("pointerleave", onPointerLeave)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("scroll", updateCachedRect)
      renderer.domElement.removeEventListener("wheel", onWheel)
      renderer.domElement.removeEventListener("click", onClick)
      renderer.domElement.removeEventListener("dblclick", onDblClick)
      fishBus.off("feed:drop", onDropFood)
      holoReticle.dispose()
      hologram.dispose()
      sprite?.dispose()
      composer.dispose()
      shockRingGeo.dispose()
      shockMat.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement)
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose?.()
          const mat = obj.material
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose?.())
          else mat?.dispose?.()
        }
      })
      // Shared geos/mats may already be gone if a mesh was still in the group;
      // dispose again is safe, and covers the emptied-group case. This also
      // covers the shockwavePool's cloned materials (shockMat.clone() per
      // ring, see spawnShockwave above): the pooled rings are added to
      // `tank` -> `scene` and never removed, so the scene.traverse sweep
      // above already disposes every clone before we get here.
      shockRingGeo.dispose()
      pelletGeo.dispose()
      shockMat.dispose()
      pelletMat.dispose()
    }
    // `fish` / `highlightSlugs` are intentionally absent: they are read through
    // refs and represented by rosterKey, so a same-roster patch (including a
    // highlight/blurb-only rebuild, e.g. a focus_fish turn on a fish already
    // in the tank) does not remount the WebGL scene. `themeKey` is also
    // intentionally absent — see the theme effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rosterKey, immersive])

  useEffect(() => {
    applyPaletteRef.current?.(circadian)
  }, [circadian, environment])

  // Theme/accent switch resamples the live palette instead of remounting the
  // scene (rAF-deferred: ThemeProvider writes the CSS vars this reads via
  // getComputedStyle in its own effect, so this must run after that commits).
  useEffect(() => {
    const handle = requestAnimationFrame(() => applyPaletteRef.current?.(circadianRef.current))
    return () => cancelAnimationFrame(handle)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeKey])

  useEffect(() => {
    applyHighlightRef.current?.()
  }, [highlightKey])

  return (
    <div
      ref={hostRef}
      className={
        immersive
          ? "relative h-full w-full min-h-[min(70vh,720px)]"
          : "relative w-full h-[320px]"
      }
    >
      <FishTags fish={fish} />
    </div>
  )
}
