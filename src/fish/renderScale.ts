/**
 * Keeps the tank smooth on slow graphics hardware (pure, no `three`).
 * Watches how long frames take and steps the picture down: first the render
 * resolution, at last the polish (beams, glow, close-up detail). It never goes
 * back up: hunting between two looks is worse than staying on the lower one.
 */
export interface RenderStep {
  scale: number
  /** Water, scenery and animals only. */
  plain: boolean
}

export interface RenderScaleRules {
  steps: readonly RenderStep[]
  /** Mean frame time that counts as slow, in seconds. */
  slowFrame: number
  /** Mean frame time of a machine without a real GPU: go straight to the last step. */
  crawl: number
  /** Frames averaged per decision, and seconds after which fewer will do. */
  frames: number
  patience: number
  minFrames: number
}

export const RENDER_SCALE: RenderScaleRules = {
  steps: [
    { scale: 1, plain: false },
    { scale: 0.8, plain: false },
    { scale: 0.65, plain: false },
    { scale: 0.5, plain: false },
    { scale: 0.5, plain: true },
  ],
  slowFrame: 1 / 34,
  crawl: 0.2,
  frames: 45,
  patience: 2,
  minFrames: 4,
}

/** Names under which browsers report drawing on the processor instead of a GPU. */
const SOFTWARE_GL = /swiftshader|llvmpipe|softpipe|software|basic render/i
export const isSoftwareGl = (rendererName: string): boolean => SOFTWARE_GL.test(rendererName)

export interface RenderScale {
  /** Feed one frame time; returns the new step when it changed. */
  sample(seconds: number): RenderStep | null
  /** Forget the running average, after a stall that was not the renderer's fault. */
  reset(): void
}

/** `software`: no GPU at all, so the first frame already asks for the last step. */
export function createRenderScale(software = false, rules: RenderScaleRules = RENDER_SCALE): RenderScale {
  const last = rules.steps.length - 1
  let step = 0
  let frames = 0
  let total = 0
  const reset = () => {
    frames = 0
    total = 0
  }
  return {
    reset,
    sample(seconds) {
      if (step >= last) return null
      if (software) {
        step = last
        return rules.steps[last]!
      }
      frames++
      total += seconds
      const enough = frames >= rules.frames || (total >= rules.patience && frames >= rules.minFrames)
      if (!enough) return null
      const mean = total / frames
      reset()
      if (mean <= rules.slowFrame) return null
      step = mean > rules.crawl ? last : step + 1
      return rules.steps[step]!
    },
  }
}
