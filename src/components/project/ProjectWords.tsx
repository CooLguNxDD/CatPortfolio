/** A project in few words: title, one number, one line. The rest opens on request. */

import { ExternalLink, MessageCircle, Plus } from "lucide-react"
import type { FishSpecimenInput } from "@/blocks/fishTankLayout"
import { DOMAIN_LABEL } from "@/blocks/fishTankTokens"
import { yearRangeLabel } from "@/fish/matchFish"
import { CountUp } from "@/visuals/CountUp"
import { resolveScene, VISUALS } from "@/visuals/resolve"
import "./project-words.css"

const { words } = VISUALS.story

export interface ProjectWordsProps {
  fish: FishSpecimenInput
  open: boolean
  onToggle: () => void
  onAsk: (prompt: string) => void
  /** Filter by one of the project's tags. */
  onTag: (tag: string) => void
  titleId?: string
}

function hrefOf(link: FishSpecimenInput["link"]): string | null {
  return (typeof link === "string" ? link : link?.href) || null
}

export function ProjectWords({ fish, open, onToggle, onAsk, onTag, titleId }: ProjectWordsProps) {
  const { headline } = resolveScene(fish)
  const href = hrefOf(fish.link)
  const where = [DOMAIN_LABEL[fish.species] ?? fish.species, yearRangeLabel(fish)].filter(Boolean).join(", ")
  const others = (fish.metrics ?? []).filter((m) => m.label !== headline?.label)
  const moreId = `more-${fish.slug}`
  return (
    <div className="project-words">
      <h3 id={titleId}>{fish.title}</h3>
      <p className="project-where">{where}</p>
      {headline ? (
        <p className="project-number">
          <CountUp value={headline.value} className="project-value" />
          <span>{headline.label}</span>
        </p>
      ) : null}
      {fish.blurb ? <p>{fish.blurb}</p> : null}
      <button type="button" className="project-toggle" aria-expanded={open} aria-controls={moreId} onClick={onToggle}>
        <Plus aria-hidden="true" />
        {open ? words.less : words.more}<span className="sr-only">, {fish.title}</span>
      </button>
      <div id={moreId} className="project-more" hidden={!open}>
        {fish.description ? <p>{fish.description}</p> : null}
        {others.length ? (
          <dl>
            {others.map((m) => (
              <div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd></div>
            ))}
          </dl>
        ) : null}
        {fish.tags?.length ? (
          <p className="project-tags">
            {fish.tags.map((tag) => (
              <button key={tag} type="button" onClick={() => onTag(tag)} title={`Show projects with ${tag}`}>{tag}</button>
            ))}
          </p>
        ) : null}
        <div className="project-links">
          <button type="button" onClick={() => onAsk(`Tell me about ${fish.title}`)}>
            <MessageCircle aria-hidden="true" /> {words.ask}<span className="sr-only">, {fish.title}</span>
          </button>
          {href ? (
            <a href={href} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" /> {typeof fish.link === "object" && fish.link?.label ? fish.link.label : "Open"}
            </a>
          ) : null}
        </div>
      </div>
    </div>
  )
}
