/** Which environment and time of day the controls sit in, and their colours. */
import { useEffect, useMemo, useState, type CSSProperties } from "react"
import { resolveCircadianPhase, resolveTankThemePalette, type CircadianPhase } from "@/blocks/fishTankTokens"
import { resolveTankEnvironment, TANK_ENVIRONMENTS } from "@/fish/env/environments"
import { hudPalette, type HudPalette } from "@/fish/env/hud"
import type { TankEnvironment } from "@/fish/env/schema"
import { usePreferencesStore } from "@/store"

/** How often "follow my clock" looks at the clock. */
const CLOCK_MS = 60_000

export interface TankHud {
  id: string
  env: TankEnvironment
  phase: CircadianPhase
  palette: HudPalette
  /** `--hud-*` custom properties for the stage; `styles/tank-console.css` maps the theme onto them. */
  style: CSSProperties
}

export function useTankHud(authored?: string): TankHud {
  const id = resolveTankEnvironment(usePreferencesStore((s) => s.tankEnv), authored)
  const mode = usePreferencesStore((s) => s.circadian)
  const theme = usePreferencesStore((s) => s.theme)
  const [clock, setClock] = useState(0)
  useEffect(() => {
    if (mode !== "auto") return
    const timer = setInterval(() => setClock((n) => n + 1), CLOCK_MS)
    return () => clearInterval(timer)
  }, [mode])
  return useMemo(() => {
    // Same answer as the water gets: a light theme keeps daylight.
    const { phase } = resolveTankThemePalette(resolveCircadianPhase(new Date(), mode))
    const env = TANK_ENVIRONMENTS[id]!
    const palette = hudPalette(env, phase)
    const style = Object.fromEntries(Object.entries(palette).map(([k, v]) => [`--hud-${k}`, v]))
    return { id, env, phase, palette, style: style as CSSProperties }
    // `clock` and `theme` are what the phase is read from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, mode, theme, clock])
}
