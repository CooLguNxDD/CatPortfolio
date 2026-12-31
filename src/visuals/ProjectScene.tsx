/** Animated picture of one project, chosen by slug from design/visuals.yaml. */

import type { ComponentType, CSSProperties } from "react"
import type { FishSpecimenInput } from "@/blocks/fishTankLayout"
import { SPECIES_FALLBACK_HEX, SPECIES_TOKEN } from "@/blocks/fishTankTokens"
import type { DomainIdType } from "@/content/schema"
import type { SceneSpec } from "@/content/visualsSchema"
import { cn } from "@/lib/utils"
import { SpecimenScene } from "./kinds"
import { SCENES } from "./registry"
import { resolveScene } from "./resolve"
import { usePlay } from "./usePlay"
import "./visuals.css"

/** Domain colour for anything that draws a fish (`--scene-accent`). */
export function sceneAccent(species: string): CSSProperties {
  const id = species as DomainIdType
  const token = SPECIES_TOKEN[id] ?? SPECIES_TOKEN.platform
  const hex = SPECIES_FALLBACK_HEX[id] ?? SPECIES_FALLBACK_HEX.platform
  return { "--scene-accent": `var(--${token}, ${hex})` } as CSSProperties
}

export function ProjectScene({ fish, className }: { fish: FishSpecimenInput; className?: string }) {
  const [ref, play] = usePlay<SVGSVGElement>()
  const { spec, count, alt } = resolveScene(fish)
  // The registry is keyed by the same `kind` the spec carries, so the pair always matches.
  const Kind = spec ? (SCENES[spec.kind] as ComponentType<{ spec: SceneSpec; count: number }>) : null
  return (
    <svg
      ref={ref}
      viewBox="0 0 480 320"
      role="img"
      aria-label={alt}
      className={cn("scene", className)}
      style={sceneAccent(fish.species)}
      data-scene={spec?.kind ?? "specimen"}
      data-play={play}
    >
      {Kind && spec ? <Kind spec={spec} count={count} /> : <SpecimenScene fish={fish} />}
    </svg>
  )
}
