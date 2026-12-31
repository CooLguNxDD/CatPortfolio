/**
 * EnvironmentPicker: swaps the water, seabed, plants and shoals of the tank.
 * The choices are the rows of `fish/env/environments.json`; picking one keeps
 * the camera and the project fish where they are.
 */
import { useId } from "react"
import { resolveTankEnvironment, TANK_ENVIRONMENT_OPTIONS } from "@/fish/env/environments"
import { usePreferencesStore } from "@/store"
import "@/styles/fish-env.css"

export function EnvironmentPicker({ authored }: { authored?: string }) {
  const name = useId()
  const current = resolveTankEnvironment(usePreferencesStore((s) => s.tankEnv), authored)
  const setTankEnv = usePreferencesStore((s) => s.setTankEnv)
  const hint = TANK_ENVIRONMENT_OPTIONS.find((o) => o.id === current)?.hint

  return (
    <fieldset className="ft-controls-block ft-env" data-testid="environment-picker">
      <legend className="ft-controls-name">Environment</legend>
      <p className="ft-controls-hint" aria-live="polite">{hint}</p>
      <div className="ft-env-grid">
        {TANK_ENVIRONMENT_OPTIONS.map((option) => (
          <label
            key={option.id}
            className="ft-env-option"
            style={{ "--env-top": option.swatch[0], "--env-low": option.swatch[1] } as React.CSSProperties}
          >
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={option.id === current}
              onChange={() => setTankEnv(option.id)}
            />
            <span className="ft-env-swatch" aria-hidden />
            <span className="ft-env-label">{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
