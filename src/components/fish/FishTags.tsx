/**
 * The tag under each project's fish: its animal, a short name, and its number
 * when the visitor points at it. React owns the words; `FishTankCanvas` moves
 * the tags and sets `data-level` every frame (`fish/labelLayout.ts`).
 */
import type { CSSProperties } from "react"

import type { FishSpecimenInput } from "@/blocks/fishTankLayout"
import type { DomainIdType } from "@/content/schema"
import { FishShape } from "@/visuals/parts"
import { sceneAccent } from "@/visuals/ProjectScene"
import { resolveScene } from "@/visuals/resolve"
import "@/styles/fish-tags.css"

export function FishTags({ fish }: { fish: FishSpecimenInput[] }) {
  return (
    <div className="ft-tags">
      {fish.map((f) => {
        const { short, headline } = resolveScene(f)
        return (
          <div key={f.slug} className="ft-tag" data-slug={f.slug} data-level="0" style={{ ...sceneAccent(f.species), "--n": short.length } as CSSProperties}>
            <span className="ft-tag-box">
              <svg viewBox="0 0 100 64" aria-hidden="true"><FishShape species={f.species as DomainIdType} /></svg>
              <span className="ft-tag-words">
                <span className="ft-tag-name">{short}</span>
                {headline ? <span className="ft-tag-fact"><b>{headline.value}</b> {headline.label}</span> : null}
              </span>
            </span>
          </div>
        )
      })}
    </div>
  )
}
