/**
 * Image-based light made from the environment's own colours: a bright window
 * of surface light above, water all around, light bounced off the ground
 * below. Gives wet skin and shells something real to reflect.
 */
import * as THREE from "three"

export interface AmbientColors {
  top: THREE.Color
  side: THREE.Color
  ground: THREE.Color
  /** Brightness of the surface window. */
  window: number
}

export function ambientLight(renderer: THREE.WebGLRenderer, c: AmbientColors): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene()
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { top: { value: c.top }, side: { value: c.side }, ground: { value: c.ground }, win: { value: c.window } },
    vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      varying vec3 d;
      uniform vec3 top; uniform vec3 side; uniform vec3 ground; uniform float win;
      void main() {
        vec3 n = normalize(d);
        vec3 c = mix(ground, side, smoothstep(-0.7, 0.05, n.y));
        c = mix(c, top, smoothstep(0.0, 0.7, n.y));
        // Snell's window, broken up by ripples.
        float ripple = 0.75 + 0.25 * sin(n.x * 17.0 + sin(n.z * 13.0) * 2.0);
        c += top * win * smoothstep(0.62, 0.8, n.y) * ripple;
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
  const geo = new THREE.SphereGeometry(10, 32, 24)
  scene.add(new THREE.Mesh(geo, mat))
  const pmrem = new THREE.PMREMGenerator(renderer)
  const target = pmrem.fromScene(scene, 0.02, 0.1, 50)
  pmrem.dispose()
  geo.dispose()
  mat.dispose()
  return target
}
