import { useLayoutEffect, useRef, useState, type RefObject } from "react"
import { prefersReducedMotion } from "@/routes/viewMode"
import { usePreferencesStore } from "@/store"
import { VISUALS } from "./resolve"

/**
 * `still`  — the finished drawing (default, reduced motion, motion switched off, print)
 * `armed`  — waiting off screen for its entrance
 * `live`   — entrance played, loops running
 * `resting`— entrance played, off screen, loops paused
 */
export type PlayState = "still" | "armed" | "live" | "resting"

/** Plays an element's entrance the first time it is on screen, then loops only while visible. */
export function usePlay<T extends Element>(): [RefObject<T | null>, PlayState] {
  const ref = useRef<T | null>(null)
  const [state, setState] = useState<PlayState>("still")
  const pageMotion = usePreferencesStore((s) => s.pageMotion)
  // Layout effect: the element is armed before its first paint, so nothing flashes.
  useLayoutEffect(() => {
    const el = ref.current
    setState("still")
    if (!pageMotion || !el || typeof IntersectionObserver === "undefined" || prefersReducedMotion()) return
    setState("armed")
    const observer = new IntersectionObserver(
      ([entry]) => {
        const seen = entry.isIntersecting && entry.intersectionRatio >= VISUALS.motion.playAt
        setState((s) => {
          if (seen) return "live"
          if (entry.isIntersecting) return s
          return s === "armed" ? s : "resting"
        })
      },
      { threshold: [0, VISUALS.motion.playAt] },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [pageMotion])
  return [ref, state]
}
