/** Opening picture: headline in the air, the whole school of projects in the water. */

import type { CSSProperties, ReactNode } from "react"
import type { FishSpecimenInput } from "@/blocks/fishTankLayout"
import type { DomainIdType } from "@/content/schema"
import { FishShape } from "@/visuals/parts"
import { sceneAccent } from "@/visuals/ProjectScene"
import { resolveScene } from "@/visuals/resolve"
import { usePlay } from "@/visuals/usePlay"
import { RimCat } from "./RimCat"
import { schoolSpots } from "./school"

export interface StoryOpeningProps {
  /** Whose portfolio this is. */
  name?: string
  headline: string
  sub: string
  links: { label: string; href: string }[]
  fish: FishSpecimenInput[]
  isLit: (fish: FishSpecimenInput) => boolean
  onPick: (slug: string) => void
  /** Primary action (or the reason there is none). */
  action: ReactNode
}

const WAVE = "M0 14 C60 2 120 2 180 14 S300 26 360 14 S480 2 540 14 S660 26 720 14 V60 H0 Z"

export function StoryOpening({ name, headline, sub, links, fish, isLit, onPick, action }: StoryOpeningProps) {
  const [ref, play] = usePlay<HTMLElement>()
  const bySlug = new Map(fish.map((f) => [f.slug, f]))
  return (
    <header ref={ref} className="story-opening" data-play={play}>
      <div className="story-air">
        {name ? <p className="story-name">{name}</p> : null}
        <h1>{headline}</h1>
        {sub ? <p className="story-sub">{sub}</p> : null}
        <div className="story-actions">
          {action}
          {links.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noreferrer">{l.label}</a>
          ))}
        </div>
        <RimCat />
      </div>
      {fish.length ? <div className="story-water">
        <svg className="story-wave story-wave--back" viewBox="0 0 720 60" preserveAspectRatio="none" aria-hidden="true"><path d={WAVE} /></svg>
        <svg className="story-wave" viewBox="0 0 720 60" preserveAspectRatio="none" aria-hidden="true"><path d={WAVE} /></svg>
        <ul className="story-school" aria-label="Projects">
          {schoolSpots(fish).map((spot, i) => {
            const f = bySlug.get(spot.slug)!
            return (
              <li
                key={spot.slug}
                data-lit={isLit(f)}
                style={{
                  ...sceneAccent(f.species),
                  "--x": `${spot.x}%`,
                  "--y": `${spot.y}%`,
                  "--size": spot.size,
                  "--i": i,
                } as CSSProperties}
              >
                <a
                  href={`#project-${f.slug}`}
                  title={f.title}
                  onClick={(e) => {
                    e.preventDefault()
                    onPick(f.slug)
                  }}
                >
                  <svg className="school-fish" viewBox="0 0 100 64" data-flip={spot.flip} aria-hidden="true">
                    <FishShape species={f.species as DomainIdType} />
                  </svg>
                  <span>{resolveScene(f).short}</span>
                </a>
              </li>
            )
          })}
        </ul>
      </div> : null}
    </header>
  )
}
