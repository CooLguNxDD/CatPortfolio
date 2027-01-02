/**
 * The console's command words. Pure: names and choices are data, `parse`
 * reads a line, `complete` finishes it. What a command does is a handler in
 * `components/fish/SceneControls.tsx`.
 */
import { depthBands, type DepthBand } from "../bathymetry"
import { TANK_ENVIRONMENT_OPTIONS } from "../env/environments"

const SWITCH = ["on", "off"] as const

/** What a visitor types for a band: "2026", or "2024" for "2024 & earlier". */
export const yearWord = (band: Pick<DepthBand & { year: string }, "year">): string => band.year.split(" ")[0]!

/** Choices per command; `null` takes any words, an empty list takes nothing. */
export const COMMANDS = {
  env: TANK_ENVIRONMENT_OPTIONS.map((o) => o.id),
  light: ["auto", "day", "night"],
  year: ["all", ...depthBands().map(yearWord)],
  sound: SWITCH,
  sonar: SWITCH,
  feed: [],
  find: null,
  ask: null,
  browse: [],
  tour: [],
  keys: [],
  up: [],
} as const satisfies Record<string, readonly string[] | null>

export type CommandId = keyof typeof COMMANDS
export type ParsedCommand = { id: CommandId; arg: string } | { suggest: readonly string[] }

const IDS = Object.keys(COMMANDS) as CommandId[]
/** Longest free text passed on. */
const MAX_WORDS = 200

const startingWith = (list: readonly string[], word: string) => list.filter((v) => v.startsWith(word))

export function parse(line: string): ParsedCommand {
  const [word = "", ...rest] = line.trim().split(/\s+/)
  const ids = startingWith(IDS, word.toLowerCase()) as CommandId[]
  const id = ids.find((v) => v === word.toLowerCase()) ?? (ids.length === 1 ? ids[0] : undefined)
  if (!word || !id) return { suggest: ids.length ? ids : IDS }
  const choices: readonly string[] | null = COMMANDS[id]
  const words = rest.join(" ")
  if (choices === null) return { id, arg: words.slice(0, MAX_WORDS) }
  if (!words || !choices.length) return { id, arg: "" }
  const found = startingWith(choices, words.toLowerCase())
  return found.length === 1 || found.includes(words.toLowerCase()) ? { id, arg: found.includes(words.toLowerCase()) ? words.toLowerCase() : found[0]! } : { suggest: choices }
}

/** The rest of the line, when there is exactly one good guess left to right. */
export function complete(line: string): string {
  const start = line.trimStart().toLowerCase()
  if (!start) return ""
  const [word = "", ...rest] = start.split(/\s+/)
  if (!/\s/.test(start)) return startingWith(IDS, word)[0]?.slice(word.length) ?? ""
  const choices: readonly string[] | null = (Object.hasOwn(COMMANDS, word) && COMMANDS[word as CommandId]) || []
  const arg = rest.join(" ")
  return startingWith(choices ?? [], arg)[0]?.slice(arg.length) ?? ""
}
