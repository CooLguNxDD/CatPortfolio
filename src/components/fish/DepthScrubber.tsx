/**
 * Year gauge: the tank's depth axis read as years, drawn as a sounding line.
 *
 * Depth already means age in the tank, so the bands come straight from
 * fish/bathymetry.ts; no per-fish year field and no layout schema change.
 * Selecting a band emits `tank:depth`, which the controller turns into a store
 * write and the canvas turns into a camera move; "All years" releases it.
 *
 * `float` is the strip over the desktop scene; `inline` is the same gauge
 * inside the console (the only copy on phones).
 */

import type { CSSProperties } from "react"
import { fishBus } from "@/fish/fishBus"
import { bandForDepth, depthBands } from "@/fish/bathymetry"
import { useFishTankStore } from "@/store"
import { cn } from "@/lib/utils"

export interface DepthScrubberProps {
  variant?: "float" | "inline"
}

export function DepthScrubber({ variant = "float" }: DepthScrubberProps) {
  const depthFocus = useFishTankStore((s) => s.depthFocus)
  const active = depthFocus == null ? null : bandForDepth(depthFocus).zone
  const stops = [
    { zone: null, name: "All years", title: "Every year", word: "all", to: null },
    ...depthBands().map((band) => ({
      zone: band.zone,
      name: `${band.year} · ${band.label}`,
      title: `${band.label} · ${band.blurb}`,
      // "2024 & earlier" as a sign.
      word: band.year.replace(/^(\d+) & earlier$/, "≤$1"),
      to: { depth01: (band.from + band.to) / 2 },
    })),
  ]

  return (
    <div
      className={cn("ft-gauge", variant === "float" ? "ft-bathymetry" : "ft-gauge--inline")}
      style={{ "--stops": stops.length, "--at": stops.findIndex((s) => s.zone === active) } as CSSProperties}
      role="group"
      aria-label="Dive by year"
    >
      {stops.map((stop) => (
        <button
          key={stop.name}
          type="button"
          aria-pressed={stop.zone === active}
          aria-label={stop.name}
          title={stop.title}
          onClick={() => fishBus.emit("tank:depth", stop.zone === active ? null : stop.to)}
        >
          {stop.word}
        </button>
      ))}
    </div>
  )
}
