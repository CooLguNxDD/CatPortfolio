import { describe, expect, it, vi } from "vitest"

import { CAT_SPEC } from "@/fish/gen/cat/build"
import { buildGiantCatRig, createCatAnimationState, stepCatAnimation, type CatAnimationState, type CatParts } from "@/object3D/Cat/mesh/catGiantMesh"

type Step = Parameters<typeof stepCatAnimation>[2]
const FACE = { x: 14, y: 32, z: -20 }
const REST: Omit<Step, "t" | "dt"> = {
  catWorldPos: { x: 12, y: 12, z: -28 },
  gazeOrigin: FACE,
  targetPos: null,
  isHunting: false,
}

function run(parts: CatParts, state: CatAnimationState, frames: number, params: Partial<Step>, from = 0): void {
  for (let i = 0; i < frames; i++) stepCatAnimation(parts, state, { ...REST, t: from + i * 0.016, dt: 0.016, ...params })
}

describe("giant cat rig", () => {
  it("has a joint for every generated part, and a click target", () => {
    const { parts } = buildGiantCatRig()
    expect(parts.tailSegments).toHaveLength(CAT_SPEC.tail.bones)
    expect(parts.hitBox.name).toBe("cat_hit")
    expect(parts.headPivot.position.toArray()).toEqual(CAT_SPEC.pivots.head)
  })

  it.each([
    ["straight ahead", { x: 14, y: 32, z: 40 }, 0, 0],
    ["left and down into the water", { x: -30, y: -4, z: 0 }, -1, 1],
    ["right and down", { x: 38, y: 0, z: 0 }, 1, 1],
  ])("looks %s without over-turning its neck", (_name, targetPos, yaw, pitch) => {
    const { parts } = buildGiantCatRig()
    run(parts, createCatAnimationState(), 200, { targetPos })
    const { x, y } = parts.headPivot.rotation
    const side = (v: number) => (Math.abs(v) < 0.08 ? 0 : Math.sign(v))
    expect([side(y), side(x)]).toEqual([yaw, pitch])
    expect(Math.abs(y)).toBeLessThan(1)
    expect(Math.abs(x)).toBeLessThan(0.8)
  })

  it("widens its pupils when it hunts", () => {
    const { parts } = buildGiantCatRig()
    const state = createCatAnimationState()
    const calm = state.pupilDilation
    run(parts, state, 40, { targetPos: { x: 8, y: 8, z: 2 }, isHunting: true })
    expect(state.pupilDilation).toBeGreaterThan(calm)
  })

  it("splashes when a swat reaches the water", () => {
    const { parts } = buildGiantCatRig()
    const state = createCatAnimationState()
    const onWaterSplash = vi.fn()
    const hunt = { targetPos: { x: 8, y: 10, z: 2 }, isHunting: true, onWaterSplash }
    run(parts, state, 1, { ...hunt, triggerSwat: true }, 1)
    expect(state.swatProgress).toBeGreaterThan(0)
    run(parts, state, 20, hunt, 1.016)
    expect(onWaterSplash).toHaveBeenCalled()
  })
})
