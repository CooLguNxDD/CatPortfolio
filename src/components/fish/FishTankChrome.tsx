/**
 * Fixed HUD layers over the WebGL canvas — surface hero + submerged toolbar.
 *
 * Dive progress (`--t`, `data-off`) is a bus-only 60fps observation, applied
 * directly to DOM refs so a dive never re-renders this component (see
 * fish/fishBus.ts). `query`/`domain` are discrete store state, read via the
 * zustand hook (normal React re-render, but only a handful of times per
 * interaction — not per frame). Every control emits onto the bus rather than
 * taking callback props; the command handler lives in hooks/useFishTank.ts.
 */

import { useEffect, useRef } from "react"
import { useShallow } from "zustand/react/shallow"
import { ArrowDown, ArrowUp, Cat, LayoutGrid, SlidersHorizontal, X } from "lucide-react"
import { useFishTankStore } from "@/store"
import { fishBus } from "@/fish/fishBus"
import { createFrameChannel } from "@/fish/frameChannel"
import { DOMAIN_LABEL } from "@/blocks/fishTankTokens"
import { cn } from "@/lib/utils"
import type { DomainIdType } from "@/content/schema"
import { FishShape } from "@/visuals/parts"
import { sceneAccent } from "@/visuals/ProjectScene"
import { VISUALS } from "@/visuals/resolve"

export interface FishTankChromeProps {
  /** Whose portfolio this is. */
  name?: string
  litCount: number
  total: number
  domains: string[]
  curationLabel: string | null
  /** Scene controls panel state, for the Controls button's aria-expanded. */
  controlsOpen?: boolean
}

/** Fixed HUD layers over the WebGL canvas. */
export function FishTankChrome({
  name,
  litCount,
  total,
  domains,
  curationLabel,
  controlsOpen = false,
}: FishTankChromeProps) {
  const { query, domain } = useFishTankStore(
    useShallow((s) => ({
      query: s.query,
      domain: s.domain,
    })),
  )

  const rootRef = useRef<HTMLDivElement | null>(null)
  const surfaceSectionRef = useRef<HTMLElement | null>(null)
  const tankSectionRef = useRef<HTMLElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const onSearchFocus = () => {
      searchRef.current?.focus()
    }
    fishBus.on("search:focus", onSearchFocus)
    return () => {
      fishBus.off("search:focus", onSearchFocus)
    }
  }, [])

  useEffect(() => {
    const channel = createFrameChannel(
      fishBus,
      "tank:progress",
      useFishTankStore.getState().getProgress(),
    )
    return channel.subscribe((t) => {
      rootRef.current?.style.setProperty("--t", String(t))
      surfaceSectionRef.current?.setAttribute("data-off", t > 0.95 ? "true" : "false")
      tankSectionRef.current?.setAttribute("data-off", t < 0.05 ? "true" : "false")
    })
  }, [])

  return (
    <div id="ui3d" className="ft-ui3d" ref={rootRef} aria-hidden={false}>
      <section ref={surfaceSectionRef} className="ft-scene ft-scene--surface" data-off="false">
        <div className="ft-hero">
          <div className="ft-hero-card">
            {name ? <p className="ft-hero-name">{name}</p> : null}
            <h2>{VISUALS.story.headline}</h2>
            <p>{VISUALS.tank.sub}</p>
            <div className="ft-row">
              <button type="button" className="ft-btn ft-cta" onClick={() => fishBus.emit("tank:dive")}>
                {VISUALS.tank.dive} <ArrowDown aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ft-btn"
                onClick={() => fishBus.emit("ask:open")}
                title="Ask about a project — patches the tank live"
              >
                <Cat aria-hidden="true" /> Ask
              </button>
            </div>
            {/* Short touch screens (phone landscape) swipe instead of tapping the row above. */}
            <p className="ft-swipe-hint" aria-hidden="true">
              {VISUALS.tank.swipe} <ArrowUp aria-hidden="true" />
            </p>
          </div>
        </div>
      </section>

      <section ref={tankSectionRef} className="ft-scene ft-scene--tank" data-off="false">
        {curationLabel ? (
          <div className="ft-waterline">
            <span>{curationLabel}</span>
            <button type="button" onClick={() => fishBus.emit("bake:dismiss")} aria-label="Clear curation filter">
              <X aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <div className="ft-tankui">
          <div className="ft-toolbar glass" role="toolbar" aria-label="Aquarium controls">
            <div className="ft-toolbar-row1">
              <span className="ft-prompt-sign" aria-hidden="true">❯</span>
              <input
                ref={searchRef}
                type="search"
                id="q"
                className="ft-input"
                value={query}
                onChange={(e) => fishBus.emit("filter:query", e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && query.trim()) {
                    e.preventDefault()
                    fishBus.emit("ask:open", { prompt: query.trim() })
                  }
                }}
                placeholder={VISUALS.tank.search}
                aria-label="Search projects or ask a question"
              />
              <div className="ft-chips" role="group" aria-label="Domain filter">
                {domains.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={cn("ft-chip", domain === d && "on")}
                    aria-pressed={domain === d}
                    title={DOMAIN_LABEL[d] || d}
                    style={sceneAccent(d)}
                    onClick={() => fishBus.emit("filter:domain", d)}
                  >
                    <svg viewBox="0 0 100 64" aria-hidden="true"><FishShape species={d as DomainIdType} /></svg>
                    <span>{DOMAIN_LABEL[d] || d}</span>
                  </button>
                ))}
              </div>
              <div className="ft-count" role="img" aria-label={`${litCount} of ${total} projects lit`} title={`${litCount}/${total}`}>
                {Array.from({ length: total }, (_, i) => <i key={i} data-lit={i < litCount} />)}
              </div>
            </div>

            <div className="ft-toolbar-row2">
              {/* Find work · ask · tune the scene (design review v2). Scene
                  toggles live in the Controls panel, one panel at a time. */}
              <button
                type="button"
                className="ft-dock-btn ft-dock-btn--main ft-dock-btn--primary"
                onClick={() => fishBus.emit("view:chrome", "flat")}
                title="See every project as a story"
              >
                <LayoutGrid className="h-4 w-4" aria-hidden />
                <span className="ft-dock-label">Browse projects</span>
              </button>
              <button
                type="button"
                className="ft-dock-btn ft-dock-btn--main"
                onClick={() => fishBus.emit("ask:toggle")}
                title="Ask a question about the work"
              >
                <Cat className="h-4 w-4" aria-hidden />
                <span className="ft-dock-label">Ask</span>
              </button>
              <button
                type="button"
                className={cn("ft-dock-btn ft-dock-btn--main", controlsOpen && "on")}
                onClick={() => fishBus.emit("controls:toggle")}
                aria-expanded={controlsOpen}
                title="Lighting, sound, sonar, feeding and timeline"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                <span className="ft-dock-label">Controls</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
