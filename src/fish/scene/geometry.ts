/** Generated mesh data → three geometry. */
import * as THREE from "three"

import type { CreatureMesh } from "@/fish/gen/creatures/bodies"
import type { MeshData } from "@/fish/gen/mesh"

export function toGeometry(m: MeshData, creature = false): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3))
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3))
  g.setAttribute("color", new THREE.BufferAttribute(m.color, 3))
  g.setAttribute("fx", new THREE.BufferAttribute(m.fx, 4))
  g.setAttribute("uv", new THREE.BufferAttribute(m.uv, 2))
  if (creature) g.setAttribute("move", new THREE.BufferAttribute(m.move, 4))
  g.setIndex(new THREE.BufferAttribute(m.position.length / 3 < 65536 ? Uint16Array.from(m.index) : m.index, 1))
  g.computeBoundingSphere()
  return g
}

/** Body and fins in one buffer for instanced schools; fin uvs are moved below -1. */
export function schoolGeometry(m: CreatureMesh): THREE.BufferGeometry {
  const { body, fins } = m
  const join = (a: Float32Array, b: Float32Array) => {
    const o = new Float32Array(a.length + b.length)
    o.set(a)
    o.set(b, a.length)
    return o
  }
  const n = body.position.length / 3
  const uv = join(body.uv, fins.uv)
  for (let i = body.uv.length; i < uv.length; i += 2) uv[i] = uv[i]! - 100
  const index = new Uint32Array(body.index.length + fins.index.length)
  index.set(body.index)
  for (let i = 0; i < fins.index.length; i++) index[body.index.length + i] = fins.index[i]! + n
  return toGeometry(
    { position: join(body.position, fins.position), normal: join(body.normal, fins.normal), color: join(body.color, fins.color), fx: join(body.fx, fins.fx), uv, move: join(body.move, fins.move), index },
    true,
  )
}
