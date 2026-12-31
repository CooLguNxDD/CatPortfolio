/**
 * EnvironmentPicker: one porthole per row of `fish/env/environments.json`,
 * in the colours its water has right now. Picking one keeps the camera and
 * the project fish where they are.
 */
import { useId, type CSSProperties } from "react"
import { TANK_ENVIRONMENTS } from "@/fish/env/environments"
import type { TankHud } from "@/hooks/useTankHud"

export function EnvironmentPicker({ hud, onPick }: { hud: TankHud; onPick: (id: string) => void }) {
  const name = useId()
  return (
    <fieldset className="ft-ports" data-testid="environment-picker">
      <legend className="sr-only">Environment</legend>
      {Object.entries(TANK_ENVIRONMENTS).map(([id, env]) => (
        <label
          key={id}
          className="ft-port"
          title={env.label}
          style={{ "--port-top": env[hud.phase].top, "--port-mid": env[hud.phase].mid, "--port-deep": env[hud.phase].deep, "--port-life": env.hud.accent } as CSSProperties}
        >
          <input type="radio" name={name} value={id} checked={id === hud.id} onChange={() => onPick(id)} />
          <span className="ft-port-glass" aria-hidden="true">
            <pre>{env.hud.plants[0]!.join("\n")}</pre>
          </span>
          <span className="sr-only">{env.label}</span>
        </label>
      ))}
    </fieldset>
  )
}
