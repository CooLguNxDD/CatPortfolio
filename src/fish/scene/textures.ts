/** Generated texture data → three textures that tile. */
import * as THREE from "three"

import type { TextureData } from "@/fish/gen/textures"

export function tiledTexture(t: TextureData, anisotropy = 1): THREE.DataTexture {
  const d = new THREE.DataTexture(t.data as Uint8Array<ArrayBuffer>, t.size, t.size, t.channels === 1 ? THREE.RedFormat : THREE.RGBAFormat)
  d.wrapS = d.wrapT = THREE.RepeatWrapping
  d.magFilter = THREE.LinearFilter
  d.minFilter = THREE.LinearMipmapLinearFilter
  d.generateMipmaps = true
  d.anisotropy = anisotropy
  d.needsUpdate = true
  return d
}
