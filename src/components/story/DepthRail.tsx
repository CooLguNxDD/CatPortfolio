/** Page depth: a small fish sinks along the rail as the visitor scrolls. */

import { useEffect, useRef, useState } from "react"
import { FishShape } from "@/visuals/parts"
import { prefersReducedMotion } from "@/routes/viewMode"

export interface RailStop {
  /** Element id to jump to. */
  id: string
  label: string
  accent?: string
}

/** Share of the viewport height at which a stop counts as reached. */
const READ_LINE = 0.45

export function DepthRail({ stops }: { stops: RailStop[] }) {
  const ref = useRef<HTMLElement | null>(null)
  const [active, setActive] = useState(0)
  useEffect(() => {
    let raf = 0
    const measure = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight
      ref.current?.style.setProperty("--p", String(max > 0 ? Math.min(1, window.scrollY / max) : 0))
      const line = window.innerHeight * READ_LINE
      const reached = stops.findLastIndex((s) => (document.getElementById(s.id)?.getBoundingClientRect().top ?? Infinity) <= line)
      setActive(Math.max(0, reached))
    }
    const onScroll = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [stops])
  return (
    <nav ref={ref} className="depth-rail" aria-label="On this page">
      <svg className="depth-diver" viewBox="0 0 100 64" aria-hidden="true"><FishShape species="mobile" /></svg>
      <ol>
        {stops.map((s, i) => (
          <li key={s.id} style={s.accent ? { ["--scene-accent" as string]: s.accent } : undefined}>
            <a
              href={`#${s.id}`}
              aria-current={i === active ? "location" : undefined}
              onClick={(e) => {
                e.preventDefault()
                document.getElementById(s.id)?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" })
              }}
            >
              <span>{s.label}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}
