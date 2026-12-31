/** Sample cost model behind the simulator. Illustrates the −30% cut; not a live bill. */

export const COST = {
  base: 10000,
  floor: 5000,
  /** `save`: dollars a month at 100%; `start`: where the slider begins. */
  levers: [
    { id: "runners", label: "Self-hosted runners", save: 3050, start: 70 },
    { id: "nat", label: "NAT and VPC trim", save: 1080, start: 55 },
    { id: "spot", label: "Reserved and spot mix", save: 680, start: 40 },
  ],
} as const

export type Levers = Record<string, number>

export const COST_START: Levers = Object.fromEntries(COST.levers.map((l) => [l.id, l.start]))

/** Monthly bill and cut for a set of lever positions (0..100). */
export function costAfter(levers: Levers): { after: number; pct: number } {
  const saved = COST.levers.reduce((sum, l) => sum + (l.save * (levers[l.id] ?? 0)) / 100, 0)
  const after = Math.max(COST.floor, COST.base - Math.round(saved))
  return { after, pct: Math.round(((COST.base - after) / COST.base) * 100) }
}
