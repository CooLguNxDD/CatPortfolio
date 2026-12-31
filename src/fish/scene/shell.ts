/** What encloses the scene: backdrop, water surface and the glass box. */
import * as THREE from "three"

import { CAT_X, CAT_Z, FLOOR_Y, TANK_HALF_D, TANK_HALF_W, WATER_Y } from "@/blocks/fishTankLayout"
import { patchWater, WATER_GLSL, waterUniforms, type WaterUniforms } from "./water"

export interface Shell {
  group: THREE.Group
  /** Call per frame: keeps the backdrop around the camera, swaps glass for open water. */
  update(camera: THREE.Camera): void
  dispose(): void
}

const FAR_SURFACE = 260

const SURFACE_GLSL = /* glsl */ `
  /** Slope of the moving surface. */
  vec2 waveSlope(vec2 p, float t) {
    vec2 g = vec2(0.0);
    vec2 d1 = vec2(0.8, 0.6); vec2 d2 = vec2(-0.5, 0.87); vec2 d3 = vec2(0.2, -0.98); vec2 d4 = vec2(-0.93, -0.36);
    g += d1 * cos(dot(p, d1) * 0.42 + t * 0.9) * 0.05;
    g += d2 * cos(dot(p, d2) * 0.71 + t * 1.15 + 1.0) * 0.05;
    g += d3 * cos(dot(p, d3) * 1.3 + t * 1.5 + 2.0) * 0.045;
    g += d4 * cos(dot(p, d4) * 2.3 + t * 1.9 + 0.5) * 0.035;
    // Fine chop from the caustic texture, whose gradient already looks like water.
    vec2 e = vec2(0.012, 0.0);
    vec2 q = p * 0.05 + t * 0.012;
    float c = texture2D(uCausticMap, q, 3.0).r;
    g += vec2(texture2D(uCausticMap, q + e.xy, 3.0).r - c, texture2D(uCausticMap, q + e.yx, 3.0).r - c) * 0.4;
    return g;
  }
`

function surfaceMaterial(water: WaterUniforms, far: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: waterUniforms(water),
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    vertexShader: "varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      ${WATER_GLSL}
      ${SURFACE_GLSL}
      void main() {
        vec3 d = normalize(vWorld - cameraPosition);
        float dist = length(vWorld - cameraPosition);
        vec2 g = waveSlope(vWorld.xz, uTime) * mix(1.0, 0.18, smoothstep(12.0, 90.0, dist));
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        if (d.y > 0.0) {
          // From below: a bright window straight up, a mirror of the deep around it.
          vec3 up = refract(d, -n, 1.33);
          vec3 mirror = waterGlow(reflect(d, -n));
          // Past 48 degrees no light comes in; a soft step stands in for the small waves.
          float open = smoothstep(0.56, 0.82, dot(d, n));
          vec3 h = normalize(mix(d, normalize(up + d * 1e-3), 0.6));
          float s = max(dot(h, uSunDir), 0.0);
          vec3 sky = uWaterTop * 1.2 + uSunGlow * (0.22 + 0.5 * pow(s, 10.0) + 2.4 * pow(s, 90.0));
          // Thin bright creases where ripples focus the light.
          float crease = texture2D(uCausticMap, vWorld.xz / (uCaustic.y * 1.7) + n.xz * 0.5 + uTime * 0.012, 1.0 + dist * 0.02).r;
          // The cat, leaning over: a dark shape with two lit eyes, bent by the ripples.
          vec2 k = (vWorld.xz - vec2(${CAT_X.toFixed(1)}, ${(CAT_Z + 10).toFixed(1)}) + n.xz * 9.0) / 8.0;
          float ears = max(1.0 - length((vec2(abs(k.x) - 0.62, k.y + 0.75)) * vec2(2.6, 1.7)), 0.0);
          float cat = max(smoothstep(1.05, 0.85, length(k * vec2(1.0, 1.15))), smoothstep(0.05, 0.25, ears));
          float eyes = smoothstep(0.17, 0.1, length((vec2(abs(k.x) - 0.38, k.y - 0.1)) * vec2(1.0, 0.8)));
          sky = mix(sky, uWaterDeep * 0.35, cat * 0.82) + vec3(0.75, 0.95, 0.2) * eyes * 0.9;
          open = max(open, cat * 0.8 * smoothstep(0.2, 0.5, dot(d, n)));
          vec3 c = mix(mirror, sky, open) + (uWaterTop * 0.35 + uSunGlow * 0.4) * crease * crease * (0.35 + open) * exp(-dist * 0.018);
          gl_FragColor = vec4(throughWater(c, vWorld), ${far ? "uOpen" : "1.0"});
          return;
        }
        // From above: see into the tank, with the room and the lamp mirrored on it.
        float f = 0.02 + 0.98 * pow(1.0 - clamp(dot(-d, n), 0.0, 1.0), 5.0);
        vec3 r = reflect(d, n);
        vec3 room = mix(uRoomLow, uRoomTop, smoothstep(-0.2, 0.9, r.y)) * 1.6 + uSunGlow * 0.05;
        float lamp = pow(max(dot(r, uSunDir), 0.0), 180.0);
        float lines = texture2D(uCausticMap, vWorld.xz / uCaustic.y + uTime * 0.01, 1.0).r;
        vec3 c = room * f + uSunGlow * lamp * 1.8 + uWaterTop * (0.05 + 0.16 * lines);
        gl_FragColor = vec4(c, clamp(f + 0.14 + lines * 0.2 + lamp, 0.0, 0.92) * (1.0 - uOpen * ${far ? "1.0" : "0.0"}));
      }`,
  })
}

/** Slim glass bars along the box edges. */
function frameGeometry(): THREE.BufferGeometry[] {
  const w = TANK_HALF_W
  const d = TANK_HALF_D
  const lo = FLOOR_Y - 3
  const hi = WATER_Y + 2.2
  const t = 0.34
  const bar = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z)
  const out: THREE.BufferGeometry[] = []
  for (const s of [-1, 1]) {
    for (const k of [-1, 1]) out.push(bar(t, hi - lo, t, s * w, (hi + lo) / 2, k * d))
    for (const y of [lo, hi]) {
      out.push(bar(w * 2 + t, t, t, 0, y, s * d))
      out.push(bar(t, t, d * 2 + t, s * w, y, 0))
    }
  }
  return out
}

export function createShell(water: WaterUniforms): Shell {
  const group = new THREE.Group()
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(300, 32, 24),
    new THREE.ShaderMaterial({
      uniforms: waterUniforms(water),
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: "varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `varying vec3 vWorld;\n${WATER_GLSL}\nvoid main(){ gl_FragColor = vec4(backdropAt(normalize(vWorld - cameraPosition)), 1.0); }`,
    }),
  )
  dome.renderOrder = -10
  dome.frustumCulled = false
  dome.name = "backdrop"

  const near = new THREE.Mesh(new THREE.PlaneGeometry(TANK_HALF_W * 2, TANK_HALF_D * 2).rotateX(-Math.PI / 2), surfaceMaterial(water, false))
  near.position.y = WATER_Y
  near.renderOrder = 5
  near.name = "water-surface"
  // A square ring around the tank, so the two never overlap.
  const outer = new THREE.Shape()
  outer.moveTo(-FAR_SURFACE, -FAR_SURFACE).lineTo(FAR_SURFACE, -FAR_SURFACE).lineTo(FAR_SURFACE, FAR_SURFACE).lineTo(-FAR_SURFACE, FAR_SURFACE)
  const hole = new THREE.Path()
  hole.moveTo(-TANK_HALF_W, -TANK_HALF_D).lineTo(-TANK_HALF_W, TANK_HALF_D).lineTo(TANK_HALF_W, TANK_HALF_D).lineTo(TANK_HALF_W, -TANK_HALF_D)
  outer.holes.push(hole)
  const far = new THREE.Mesh(new THREE.ShapeGeometry(outer).rotateX(-Math.PI / 2), surfaceMaterial(water, true))
  far.position.y = WATER_Y
  far.renderOrder = 4

  const glass = new THREE.Group()
  glass.name = "glass"
  const barMat = patchWater(
    new THREE.MeshStandardMaterial({ color: "#bfe6df", roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.6 }),
    water,
    { key: "glass", caustics: false },
  )
  const bars = frameGeometry()
  for (const g of bars) glass.add(new THREE.Mesh(g, barMat))
  const paneMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms(water),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: "varying vec3 vWorld; varying vec3 vN; varying vec2 vUv; void main(){ vUv = uv; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */ `
      varying vec3 vWorld; varying vec3 vN; varying vec2 vUv;
      uniform vec3 uRoomTop; uniform vec3 uSunGlow; uniform float uOpen;
      void main() {
        vec3 d = normalize(vWorld - cameraPosition);
        float f = 0.03 + 0.6 * pow(1.0 - abs(dot(d, normalize(vN))), 4.0);
        float streak = smoothstep(0.06, 0.0, abs(fract(vUv.x * 1.3 + vUv.y * 0.55) - 0.32)) * 0.05 + smoothstep(0.02, 0.0, abs(fract(vUv.x * 1.3 + vUv.y * 0.55) - 0.42)) * 0.04;
        gl_FragColor = vec4(uRoomTop * 2.0 + uSunGlow * 0.35, (f * 0.35 + streak) * (1.0 - uOpen));
      }`,
  })
  const pane = (w: number, x: number, z: number, ry: number) => {
    const h = WATER_Y + 2.2 - (FLOOR_Y - 3)
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paneMat)
    m.position.set(x, FLOOR_Y - 3 + h / 2, z)
    m.rotation.y = ry
    m.renderOrder = 6
    glass.add(m)
  }
  for (const s of [-1, 1]) {
    pane(TANK_HALF_W * 2, 0, s * TANK_HALF_D, s > 0 ? 0 : Math.PI)
    pane(TANK_HALF_D * 2, s * TANK_HALF_W, 0, (s * Math.PI) / 2)
  }
  group.add(dome, far, near, glass)

  return {
    group,
    update(camera) {
      dome.position.copy(camera.position)
      const open = water.uOpen.value
      far.visible = open > 0.01
      // Seen from below nothing shows through the surface, so the lens and the
      // light beams must measure to it, not to the cat tower behind it.
      for (const m of [near, far]) m.material.depthWrite = open > 0.5
      glass.visible = open < 0.6
      barMat.opacity = 0.6 * (1 - Math.min(1, open / 0.6))
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        ;(m.material as THREE.Material | undefined)?.dispose()
      })
    },
  }
}
