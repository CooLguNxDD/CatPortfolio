/**
 * The swappable aquarium environments. Everything about one (water, light,
 * seabed, plants, fish) is a row in `environments.json`; adding an
 * environment is a data edit. No `three` here: the picker imports this file.
 */
import RAW from "./environments.json"
import type { TankEnvironment } from "./schema"

export const TANK_ENVIRONMENTS = RAW as unknown as Readonly<Record<string, TankEnvironment>>

export const DEFAULT_TANK_ENVIRONMENT = "reef"

export interface TankEnvironmentOption {
  id: string
  label: string
  hint: string
  swatch: readonly [string, string]
}

/** What the picker shows, in file order. */
export const TANK_ENVIRONMENT_OPTIONS: readonly TankEnvironmentOption[] = Object.entries(TANK_ENVIRONMENTS).map(
  ([id, { label, hint, swatch }]) => ({ id, label, hint, swatch }),
)

export function isTankEnvironment(id: string | null | undefined): id is string {
  return typeof id === "string" && Object.hasOwn(TANK_ENVIRONMENTS, id)
}

/** Visitor's pick, else the layout's `tankTheme`, else the default. */
export function resolveTankEnvironment(preference?: string | null, authored?: string | null): string {
  return [preference, authored].find(isTankEnvironment) ?? DEFAULT_TANK_ENVIRONMENT
}
