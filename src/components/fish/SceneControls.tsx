/**
 * SceneControls: the underwater console. A window on the environment as moving
 * text, portholes to swap it, a sun and moon switch, instrument tiles, the
 * year gauge and a command line that does the same things.
 *
 * Every tile runs a command (`fish/console/commands.ts`) and the console types
 * it out, so the pictures teach the words. State stays in the store slices and
 * on the bus; this file only maps a command to them.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { useShallow } from "zustand/react/shallow"
import { Clock, Compass, Fish, Keyboard, Moon, Rotate3d, Sparkles, Sun, Target, X, ZoomIn, type LucideIcon } from "lucide-react"
import { ConsolePrompt } from "@/components/fish/ConsolePrompt"
import { ConsoleScene } from "@/components/fish/ConsoleScene"
import { DepthScrubber } from "@/components/fish/DepthScrubber"
import { EnvironmentPicker } from "@/components/fish/EnvironmentPicker"
import { depthBands } from "@/fish/bathymetry"
import { parse, yearWord, type CommandId } from "@/fish/console/commands"
import { TANK_ENVIRONMENTS } from "@/fish/env/environments"
import { fishBus } from "@/fish/fishBus"
import { useFocusTrap } from "@/hooks/useFocusTrap"
import { useStill } from "@/hooks/useStill"
import type { TankHud } from "@/hooks/useTankHud"
import { useFishTankStore, usePreferencesStore } from "@/store"

export interface SceneControlsProps {
  open: boolean
  onClose: () => void
  /** Job-bake highlight tile, only when the layout is tailored. */
  showBake?: boolean
  hud: TankHud
}

type Light = "auto" | "day" | "night"
const LIGHTS: readonly { id: Light; label: string; Icon: LucideIcon }[] = [
  { id: "auto", label: "Follow my clock", Icon: Clock },
  { id: "day", label: "Day", Icon: Sun },
  { id: "night", label: "Night", Icon: Moon },
]

/** What a move does (picture) and the move itself (word). */
const MOVES: Record<"touch" | "mouse", readonly { word: string; does: string; Icon: LucideIcon }[]> = {
  touch: [
    { word: "Drag", does: "Look around", Icon: Rotate3d },
    { word: "Pinch", does: "Zoom", Icon: ZoomIn },
    { word: "Tap", does: "Open a project", Icon: Fish },
    { word: "Double-tap", does: "Feed", Icon: Sparkles },
  ],
  mouse: [
    { word: "Drag", does: "Look around", Icon: Rotate3d },
    { word: "Scroll", does: "Zoom", Icon: ZoomIn },
    { word: "Click", does: "Open a project", Icon: Fish },
    { word: "Double-click", does: "Feed", Icon: Sparkles },
  ],
}

const SWITCH: Readonly<Record<string, boolean | undefined>> = { on: true, off: false }

/** What each command does. */
const RUN: Record<CommandId, (arg: string) => void> = {
  env: (id) => id && usePreferencesStore.getState().setTankEnv(id),
  light: (mode) => (mode ? usePreferencesStore.getState().setCircadian(mode as Light) : usePreferencesStore.getState().cycleCircadian()),
  year: (word) => {
    const band = depthBands().find((b) => yearWord(b) === word)
    fishBus.emit("tank:depth", band ? { depth01: (band.from + band.to) / 2 } : null)
  },
  sound: (v) => useFishTankStore.getState().toggleSound(SWITCH[v]),
  sonar: (v) => useFishTankStore.getState().toggleSonar(SWITCH[v]),
  feed: () => useFishTankStore.getState().dropFood(),
  find: (words) => fishBus.emit("filter:query", words),
  ask: (words) => fishBus.emit("ask:open", words ? { prompt: words } : undefined),
  browse: () => fishBus.emit("view:chrome", "flat"),
  tour: () => fishBus.emit("tutorial:open"),
  keys: () => fishBus.emit("shortcuts:toggle"),
  up: () => fishBus.emit("tank:surface"),
}

function isCoarsePointer(): boolean {
  if (typeof matchMedia !== "function") return false
  try {
    return matchMedia("(pointer: coarse)").matches
  } catch {
    return false
  }
}

function Tile({ label, word, pressed, onClick, children }: {
  /** Full name for assistive tech and the tooltip. */
  label: string
  word: string
  pressed?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" className="ft-tile" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
      <span className="ft-tile-art" aria-hidden="true">{children}</span>
      <span className="ft-tile-word" aria-hidden="true">{word}</span>
    </button>
  )
}

const bars = (n: number) => Array.from({ length: n }, (_, i) => <i key={i} style={{ "--i": i } as CSSProperties} />)

/** Bottom sheet on phones, anchored window on desktop. */
export function SceneControls(props: SceneControlsProps) {
  return props.open ? <Console {...props} /> : null
}

function Console({ onClose, showBake = false, hud }: SceneControlsProps) {
  const panelRef = useRef<HTMLElement | null>(null)
  const still = useStill()
  const [touch] = useState(isCoarsePointer)
  const [log, setLog] = useState({ n: 0, text: "", ok: true })
  const circadian = usePreferencesStore((s) => s.circadian)
  const { soundEnabled, sonarOpen } = useFishTankStore(useShallow((s) => ({ soundEnabled: s.soundEnabled, sonarOpen: s.sonarOpen })))
  useFocusTrap(true, panelRef)

  // The picked environment, not the text field: opening must not raise a phone's keyboard.
  useEffect(() => {
    panelRef.current?.querySelector<HTMLElement>("input:checked")?.focus({ preventScroll: true })
  }, [])

  const envs = Object.keys(TANK_ENVIRONMENTS)
  const nextEnv = envs[(envs.indexOf(hud.id) + 1) % envs.length]

  const run = useCallback((line: string) => {
    const command = parse(line)
    const ok = "id" in command
    if (ok) RUN[command.id](command.arg)
    setLog((l) => ({ n: l.n + 1, ok, text: ok ? `${command.id} ${command.arg}`.trim() : command.suggest.join("  ") }))
  }, [])

  return (
    <section ref={panelRef} className="ft-console glass" role="dialog" aria-modal="false" aria-labelledby="ft-console-title" data-testid="scene-controls">
      <header className="ft-console-bar">
        <h2 id="ft-console-title" className="sr-only">Scene controls</h2>
        <span aria-hidden="true">cat@tank:<b>~/{hud.id}</b><i className="ft-caret" /></span>
        <button type="button" onClick={onClose} aria-label="Close scene controls"><X aria-hidden="true" /></button>
      </header>

      <ConsoleScene hud={hud} still={still} onFeed={() => run("feed")} />

      <EnvironmentPicker hud={hud} onPick={(id) => run(`env ${id}`)} />

      <div className="ft-console-tools">
        <fieldset className="ft-light" style={{ "--at": LIGHTS.findIndex((l) => l.id === circadian) } as CSSProperties}>
          <legend className="sr-only">Light</legend>
          {LIGHTS.map(({ id, label, Icon }) => (
            <label key={id} title={label}>
              <input type="radio" name="ft-light" checked={circadian === id} onChange={() => run(`light ${id}`)} />
              <Icon aria-hidden="true" />
              <span className="sr-only">{label}</span>
            </label>
          ))}
        </fieldset>
        <Tile label="Sound" word="sound" pressed={soundEnabled} onClick={() => run(`sound ${soundEnabled ? "off" : "on"}`)}>
          <span className="ft-art-eq">{bars(5)}</span>
        </Tile>
        <Tile label="Sonar" word="sonar" pressed={sonarOpen} onClick={() => run(`sonar ${sonarOpen ? "off" : "on"}`)}>
          <span className="ft-art-radar" />
        </Tile>
        <Tile label="Feed the fish" word="feed" onClick={() => run("feed")}>
          <span key={log.n} className="ft-art-food" data-fed={log.text === "feed"}>{bars(3)}</span>
        </Tile>
        {showBake ? (
          <Tile label="Highlight projects for this job" word="job" onClick={() => fishBus.emit("bake:apply")}><Target /></Tile>
        ) : null}
        <Tile label="Show tutorial" word="tour" onClick={() => run("tour")}><Compass /></Tile>
        {touch ? null : <Tile label="All keyboard shortcuts" word="keys" onClick={() => run("keys")}><Keyboard /></Tile>}
      </div>

      <DepthScrubber variant="inline" />

      <ul className="ft-moves" aria-label={touch ? "Gestures" : "Mouse"}>
        {MOVES[touch ? "touch" : "mouse"].map(({ word, does, Icon }) => (
          <li key={word} title={does}><Icon aria-hidden="true" /><span>{word}</span><span className="sr-only">: {does}</span></li>
        ))}
      </ul>

      <footer className="ft-console-foot">
        <p className="ft-log" role="status" data-ok={log.ok}>
          {log.text ? <span key={log.n} style={{ "--n": log.text.length } as CSSProperties}>{log.text}</span> : null}
        </p>
        {touch ? null : <ConsolePrompt example={`env ${nextEnv}`} onRun={run} />}
      </footer>
    </section>
  )
}
