/** The console's window: the current environment as moving text, drawn on a small canvas. */
import { useEffect, useRef } from "react"
import { fishBus } from "@/fish/fishBus"
import { AIR_ROWS, consoleScene, type Pellet, type Tone } from "@/fish/console/scene"
import type { TankHud } from "@/hooks/useTankHud"

const ROWS = 11
const FONT_PX = 12
const LINE_PX = 13
/** Text moves in steps; more frames would only cost battery. */
const FRAME_MS = 90
/** Seconds a pellet stays, and the moment a still picture shows. */
const PELLET_LIFE = 5
const STILL_AT = 6
/** Share of black over the water, so the characters read. */
const WATER_SHADE = 0.45

function toneColors({ env, phase, palette }: TankHud): Record<Tone, string> {
  const mood = env[phase]
  return {
    sky: mood.sunGlow,
    cat: palette.fg,
    crest: mood.top,
    water: palette.glow,
    plant: env.swatch[0],
    bloom: palette.accent,
    fish: palette.fg,
    food: palette.accent,
    floor: mood.ambient.side,
  }
}

export function ConsoleScene({ hud, still, onFeed }: { hud: TankHud; still: boolean; onFeed: () => void }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const food = useRef<Pellet[]>([])

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    const colors = toneColors(hud)
    const mood = hud.env[hud.phase]
    const font = `${FONT_PX}px ${getComputedStyle(canvas).fontFamily}`
    const now = () => performance.now() / 1000

    const paint = (t: number) => {
      const width = canvas.clientWidth
      if (!width) return
      const height = ROWS * LINE_PX
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.scale(dpr, dpr)
      const line = (AIR_ROWS - 0.6) * LINE_PX
      const water = ctx.createLinearGradient(0, line, 0, height)
      water.addColorStop(0, mood.mid)
      water.addColorStop(1, mood.deep)
      ctx.fillStyle = water
      ctx.fillRect(0, line, width, height)
      ctx.fillStyle = `rgba(0,0,0,${WATER_SHADE})`
      ctx.fillRect(0, line, width, height)
      ctx.font = font
      ctx.textBaseline = "middle"
      const cell = ctx.measureText("M").width
      const cols = Math.max(20, Math.floor(width / cell))
      food.current = food.current.filter((p) => t - p.born < PELLET_LIFE)
      for (const c of consoleScene({ spec: hud.env.hud, cols, rows: ROWS, t, night: hud.phase === "night", food: food.current })) {
        ctx.fillStyle = colors[c.tone]
        ctx.fillText(c.ch, c.x * cell, (c.y + 0.5) * LINE_PX)
      }
    }

    const onFood = () => {
      if (!still) food.current.push({ at: 0.1 + Math.random() * 0.8, born: now() })
    }
    fishBus.on("feed:drop", onFood)
    let raf = 0
    let last = 0
    const loop = (ms: number) => {
      raf = requestAnimationFrame(loop)
      if (ms - last < FRAME_MS) return
      last = ms
      paint(now())
    }
    if (still) paint(STILL_AT)
    else raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      fishBus.off("feed:drop", onFood)
    }
  }, [hud, still])

  // A second way to feed; the Feed button is the labelled one.
  return <canvas ref={ref} className="ft-console-scene" style={{ height: ROWS * LINE_PX }} aria-hidden="true" onClick={onFeed} />
}
