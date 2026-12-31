import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react"
import type { PipelineContent } from "@/content/pipelineSchema"
import { usePreferencesStore } from "@/store"
import { VISUALS } from "@/visuals/resolve"
import { buildStops, createTimeline, type PipelineStop } from "./timeline"

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)"
const STEP_MS = VISUALS.motion.flow * VISUALS.motion.unitMs

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

/** No motion when the system or the site's own switch says so; assumes so until a browser answers. */
function useStill() {
  const reduced = useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(REDUCED_MOTION).matches, () => true)
  return !usePreferencesStore((s) => s.pageMotion) || reduced
}

const percent = (progress: number) => `${(progress * 100).toFixed(3)}%`

/** Anything the visitor does to move the page themselves takes over from autoplay. */
const TAKE_OVER = ["wheel", "touchmove", "keydown"] as const

interface Props {
  content: PipelineContent
  /** The stop the pictures and the list show; null = no motion, show everything finished. */
  onStop: (stop: PipelineStop | null) => void
}

/**
 * The transport bar: one token travelling the Act 1 stages, the Act 2 hops and back.
 * Progressive enhancement only: the page never depends on it, and without motion it renders nothing visible.
 * Driven by play, by the step buttons, and by the page scroll (the stop nearest the viewport centre).
 */
export default function PipelineMotion({ content, onStop }: Props) {
  const still = useStill()
  const timeline = useMemo(() => createTimeline(buildStops(content)), [content])
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const playingRef = useRef(false)
  const stop = timeline.stops[index]
  const last = timeline.stops.length - 1

  useEffect(() => {
    onStop(still ? null : stop)
    return () => onStop(null)
  }, [still, stop, onStop])

  useEffect(() => {
    playingRef.current = playing
  }, [playing])

  // Autoplay: one stop per beat, keeping the stop in view, until the end or the visitor takes over.
  useEffect(() => {
    if (!playing || still) return
    const item = rootRef.current?.closest("article")?.querySelector(`[data-stop-id="${stop.id}"]`)
    item?.scrollIntoView({ block: "center", behavior: "smooth" })
    const timer = window.setTimeout(() => {
      if (index === last) setPlaying(false)
      else setIndex(timeline.nextStop(index))
    }, STEP_MS)
    return () => window.clearTimeout(timer)
  }, [playing, still, index, last, stop.id, timeline])

  useEffect(() => {
    if (!playing) return
    const pause = (event: Event) => {
      // Keys pressed on the bar are the bar's own buttons.
      if (event.type === "keydown" && rootRef.current?.contains(event.target as Node)) return
      setPlaying(false)
    }
    for (const type of TAKE_OVER) window.addEventListener(type, pause, { passive: true })
    return () => {
      for (const type of TAKE_OVER) window.removeEventListener(type, pause)
    }
  }, [playing])

  const step = useCallback((next: (index: number) => number) => {
    setPlaying(false)
    setIndex(next)
  }, [])

  const togglePlay = () => {
    if (!playing && index === last) setIndex(0)
    setPlaying(!playing)
  }

  // Scroll drives the token: the stop item closest to the viewport centre band wins.
  useEffect(() => {
    const page = rootRef.current?.closest("article")
    if (still || !page || typeof IntersectionObserver === "undefined") return
    const inBand = new Set<HTMLElement>()
    const onIntersect: IntersectionObserverCallback = (entries) => {
      for (const entry of entries) {
        const item = entry.target as HTMLElement
        if (entry.isIntersecting) inBand.add(item)
        else inBand.delete(item)
      }
      if (playingRef.current) return
      const centre = window.innerHeight / 2
      let nearest: HTMLElement | undefined
      let distance = Infinity
      for (const item of inBand) {
        const box = item.getBoundingClientRect()
        const d = Math.abs(box.top + box.height / 2 - centre)
        if (d < distance) [nearest, distance] = [item, d]
      }
      const id = nearest?.dataset.stopId
      if (!id) return
      // Keep a return-leg stop when its hop is the item in view; otherwise jump to the outbound stop.
      setIndex((current) => {
        if (timeline.stops[current].id === id) return current
        const next = timeline.indexOfId(id)
        return next === -1 ? current : next
      })
    }
    // The centre band is 10% of the viewport height. Pixels, not percentages: a percentage
    // rootMargin may resolve against the root's width, which collapses the band on landscape screens.
    let observer: IntersectionObserver | undefined
    const observe = () => {
      observer?.disconnect()
      inBand.clear()
      const inset = Math.round(window.innerHeight * 0.45)
      observer = new IntersectionObserver(onIntersect, { rootMargin: `-${inset}px 0px -${inset}px 0px` })
      page.querySelectorAll<HTMLElement>("[data-stop-id]").forEach((item) => observer?.observe(item))
    }
    observe()
    window.addEventListener("resize", observe)
    return () => {
      window.removeEventListener("resize", observe)
      observer?.disconnect()
    }
  }, [still, timeline])

  if (still) return <span hidden data-testid="pipeline-motion-static" />

  return (
    <div ref={rootRef} className="pipeline-motion" data-testid="pipeline-motion" role="group" aria-label="Request walkthrough">
      <button type="button" className="pipeline-play" data-testid="pipeline-play" onClick={togglePlay}>
        {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        {playing ? "Pause" : "Play"}
      </button>
      <div className="pipeline-motion-main">
        <p className="pipeline-motion-status" aria-live={playing ? "off" : "polite"} aria-atomic="true">
          <strong>{stop.name}</strong>
          {stop.leg === "back" ? <span>on the way back</span> : null}
          {timeline.isActBoundary(index) ? (
            <span data-testid="pipeline-motion-caption">Now serving the request you just saw</span>
          ) : null}
        </p>
        <div className="pipeline-motion-rail" aria-hidden="true">
          <span className="pipeline-motion-track" />
          {timeline.stops.map((s) => (
            <span
              key={s.index}
              className="pipeline-motion-tick"
              data-act={s.act}
              data-visited={s.index <= index}
              style={{ left: percent(timeline.progressFor(s.index)) }}
            />
          ))}
          <span
            data-testid="pipeline-token"
            className="pipeline-token"
            data-stop={stop.id}
            data-act={stop.act}
            data-leg={stop.leg}
            style={{ left: percent(timeline.progressFor(index)) }}
          />
        </div>
      </div>
      <button
        type="button"
        className="pipeline-step-button"
        data-testid="pipeline-step-prev"
        aria-label="Previous stop"
        aria-disabled={index === 0}
        onClick={() => step(timeline.prevStop)}
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <button
        type="button"
        className="pipeline-step-button"
        data-testid="pipeline-step-next"
        aria-label="Next stop"
        aria-disabled={index === last}
        onClick={() => step(timeline.nextStop)}
      >
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  )
}
