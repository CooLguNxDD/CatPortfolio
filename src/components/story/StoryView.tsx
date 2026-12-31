/**
 * Story view (`?v=text`): the portfolio as one dive. The opening shows every
 * project as a fish, each project gets a station with a moving picture, and the
 * agent-made layout blocks follow for whoever wants to go deeper. No WebGL.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Link, useRouter } from "@tanstack/react-router"
import { Cat } from "lucide-react"
import { AgentStatusPill } from "@/components/AgentStatusPill"
import { ChatPanel } from "@/components/chat/ChatPanel"
import type { FishSpecimenInput } from "@/blocks/fishTankLayout"
import { SPECIES_TOKEN, DOMAIN_LABEL } from "@/blocks/fishTankTokens"
import type { DomainIdType, Layout } from "@/content/schema"
import { fishBus } from "@/fish/fishBus"
import { domainsInSchool, filterFish, highlightSet, orderFishForRecruiter } from "@/fish/matchFish"
import type { FishSceneConfig } from "@/fish/sceneFromLayout"
import { LayoutRenderer } from "@/render/LayoutRenderer"
import { normalizeDagLevels, splitFolded, type Presentation } from "@/render/dagLevels"
import { prefersReducedMotion } from "@/routes/viewMode"
import type { DemoSearch } from "@/router"
import { useChatStore, useLayoutStore } from "@/store"
import { resolveScene, VISUALS } from "@/visuals/resolve"
import { DepthRail, type RailStop } from "./DepthRail"
import { ProjectStation } from "./ProjectStation"
import { StoryOpening } from "./StoryOpening"
import "@/visuals/visuals.css"
import "./story.css"

const { story } = VISUALS

/** Bring a project on screen, unless the reader is already looking at it. */
function seek(slug: string, behavior: ScrollBehavior): void {
  const station = document.getElementById(`project-${slug}`)
  if (!station) return
  const top = station.getBoundingClientRect().top
  if (top >= 0 && top < window.innerHeight / 2) return
  station.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : behavior, block: "start" })
}

export interface StoryViewProps {
  layout: Layout
  scene: FishSceneConfig
  /** Project whose details are open (`?f=`). */
  focus: string | null
  /** Late projects are in; a shared link can now be scrolled to. */
  settled: boolean
  /** Built for one job (`?j=` or a tailored bake). */
  tailored: boolean
  demoSearch: DemoSearch
  /** Tank button, or a note on why there is none. */
  action: ReactNode
  /** One line on where this layout came from. */
  source: string
}

function heroOf(layout: Layout) {
  return layout.blocks.find((b) => b.type === "hero") ?? null
}

export function StoryView({ layout, scene, focus, settled, tailored, demoSearch, action, source }: StoryViewProps) {
  const [query, setQuery] = useState("")
  const [domain, setDomain] = useState<string | null>(null)
  const [askOpen, setAskOpen] = useState(false)
  const askRef = useRef<HTMLElement | null>(null)
  const launcherRef = useRef<HTMLButtonElement | null>(null)
  const router = useRouter()
  const shownIds = useLayoutStore((s) => s.shownBlockIds)
  const heroBlock = heroOf(layout)
  const hero = heroBlock?.props
  // The default page has its own headline; a tailored or chat-edited hero speaks for itself.
  const heroSpeaks = tailored || Boolean(heroBlock && shownIds.includes(heroBlock.id))

  const highlights = layout.meta?.highlightSlugs ?? scene.highlightSlugs
  const ordered = useMemo(() => orderFishForRecruiter(scene.fish, highlights), [scene.fish, highlights])
  const shown = useMemo(() => filterFish(ordered, { query, domain }), [ordered, query, domain])
  const stations = shown.slice(0, story.stationLimit)
  const more = shown.slice(story.stationLimit)
  const domains = useMemo(() => domainsInSchool(scene.fish), [scene.fish])
  const lit = useMemo(() => {
    const slugs = new Set(shown.map((f) => f.slug))
    const bake = tailored ? highlightSet(highlights) : new Set<string>()
    return (slug: string) => slugs.has(slug) && (!bake.size || bake.has(slug.toLowerCase()))
  }, [shown, tailored, highlights])

  const presentation = useMemo<Presentation>(() => {
    const told = scene.fish.length > 0
    return {
      told: told ? story.absorbs.always : ["hero"],
      hide: told && !tailored ? story.absorbs.untailored : [],
      keep: shownIds,
      fold: story.folds,
      foldTitle: story.foldTitle,
      quiet: !tailored,
    }
  }, [scene.fish.length, tailored, shownIds])

  const stops = useMemo<RailStop[]>(() => {
    const ids = new Set(splitFolded(layout, presentation).open.map((b) => b.id))
    const levels = normalizeDagLevels(layout).filter((l) => l.nodes.some((n) => ids.has(n)))
    return [
      { id: "story-top", label: "Surface" },
      ...stations.map((f) => ({
        id: `project-${f.slug}`,
        label: resolveScene(f).short,
        accent: `var(--${SPECIES_TOKEN[f.species as DomainIdType] ?? SPECIES_TOKEN.platform})`,
      })),
      ...levels.map((l) => ({ id: `level-${l.level}`, label: l.label })),
    ]
    // `stations` is derived from `shown`; the slugs are what matters here.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, presentation, shown])

  // A project picked while the page is open (a fish, chat) glides into view.
  // One the page arrives with (a shared link, coming from the tank) is simply
  // there: the router resets the scroll after it renders, so go again after that.
  const arrivedRef = useRef(false)
  useEffect(() => {
    if (!settled) return
    const arrived = arrivedRef.current
    arrivedRef.current = true
    if (!focus) return
    seek(focus, arrived ? "smooth" : "auto")
    if (arrived) return
    const off = router.subscribe("onRendered", () => {
      seek(focus, "auto")
      off()
    })
    return off
  }, [focus, settled, router])

  useEffect(() => {
    const open = (payload?: { prompt?: string } | void) => {
      setAskOpen(true)
      if (payload?.prompt) useChatStore.getState().setPendingPrompt(payload.prompt)
    }
    const close = () => setAskOpen(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close()
    }
    window.addEventListener("keydown", onKey)
    fishBus.on("ask:open", open)
    fishBus.on("ask:close", close)
    return () => {
      window.removeEventListener("keydown", onKey)
      fishBus.off("ask:open", open)
      fishBus.off("ask:close", close)
    }
  }, [])

  // Focus follows the panel: into the question box, and back to where it was opened.
  useEffect(() => {
    if (!askOpen) return
    const opener = document.activeElement
    // The box is disabled until Ask is connected; then the panel itself takes focus.
    const target = askRef.current?.querySelector<HTMLElement>("textarea:enabled") ?? askRef.current
    target?.focus()
    return () => {
      const back = opener instanceof HTMLElement && opener !== document.body && opener.isConnected ? opener : launcherRef.current
      back?.focus()
    }
  }, [askOpen])

  const station = (f: FishSpecimenInput) => {
    const open = focus === f.slug
    return (
      <ProjectStation
        key={f.slug}
        fish={f}
        open={open}
        onToggle={() => (open ? fishBus.emit("fish:release") : fishBus.emit("fish:pick", { slug: f.slug }))}
        onAsk={(prompt) => fishBus.emit("ask:open", { prompt })}
        onTag={(tag) => {
          setDomain(null)
          setQuery(tag)
          document.getElementById("projects-title")?.scrollIntoView({ block: "center" })
        }}
      />
    )
  }

  return (
    <div className="story" id="story-top">
      <DepthRail stops={stops} />
      <StoryOpening
        name={hero?.name}
        headline={(heroSpeaks && hero?.tagline) || story.headline}
        sub={(heroSpeaks && hero?.pitch) || (scene.fish.length ? story.sub : "")}
        links={hero?.links ?? []}
        fish={ordered.slice(0, story.stationLimit)}
        isLit={(f) => lit(f.slug)}
        onPick={(slug) => {
          setQuery("")
          setDomain(null)
          fishBus.emit("fish:pick", { slug })
          // Picking the project that is already open changes no address, so go there directly.
          if (slug === focus) requestAnimationFrame(() => seek(slug, "smooth"))
        }}
        action={action}
      />

      {scene.fish.length ? <section className="story-projects" data-fishtank-flat aria-labelledby="projects-title">
        <div className="story-bar">
          <h2 id="projects-title">{tailored && scene.curationLabel ? scene.curationLabel : "Projects"}</h2>
          <div className="segments" role="group" aria-label="Filter by field">
            <button type="button" aria-pressed={!domain} onClick={() => setDomain(null)}>All</button>
            {domains.map((d) => (
              <button key={d} type="button" aria-pressed={domain === d} onClick={() => setDomain(domain === d ? null : d)}>
                {DOMAIN_LABEL[d] ?? d}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={story.words.search}
            aria-label="Filter projects"
          />
        </div>
        {stations.map(station)}
        {more.length ? (
          <>
            <h2 className="story-more-title">{story.moreTitle}</h2>
            <div className="story-more">{more.map(station)}</div>
          </>
        ) : null}
        {shown.length === 0 ? (
          <p className="story-empty">
            {story.words.empty}{" "}
            <button type="button" onClick={() => { setQuery(""); setDomain(null) }}>{story.words.reset}</button>
          </p>
        ) : null}
      </section> : null}

      <section className="story-deep" aria-labelledby="deep-title" data-print-root>
        <h2 id="deep-title">{story.deepTitle}</h2>
        <LayoutRenderer layout={layout} themeMode="ask" presentation={presentation} />
        <div className="story-end">
          <Link to="/pipeline" search={demoSearch} data-testid="pipeline-text-link">How this portfolio tailors itself</Link>
          <AgentStatusPill />
          <span>{source}</span>
        </div>
      </section>

      {askOpen ? (
        <aside
          ref={askRef}
          tabIndex={-1}
          className="story-ask"
          aria-label="Ask Agent"
          data-ask-panel
        >
          <ChatPanel layout={layout} view="text" onClose={() => setAskOpen(false)} />
        </aside>
      ) : null}
      <button ref={launcherRef} type="button" className="story-ask-button" hidden={askOpen} onClick={() => setAskOpen(true)}>
        <Cat aria-hidden="true" /> Ask
      </button>
    </div>
  )
}
