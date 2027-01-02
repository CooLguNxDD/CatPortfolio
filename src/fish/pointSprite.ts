/** Soft round sprite for glow, wake and focus effects. */
import * as THREE from "three"

export function buildPointSprite(size = 64): THREE.Texture | null {
  if (typeof document === "undefined") return null
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  ctx.clearRect(0, 0, size, size)
  const r = size / 2
  const grad = ctx.createRadialGradient(r, r, 0, r, r, r)
  grad.addColorStop(0, "rgba(255, 255, 255, 1)")
  grad.addColorStop(0.35, "rgba(255, 255, 255, 0.75)")
  grad.addColorStop(0.7, "rgba(255, 255, 255, 0.2)")
  grad.addColorStop(1, "rgba(255, 255, 255, 0)")
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}
