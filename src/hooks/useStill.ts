import { useSyncExternalStore } from "react"
import { usePreferencesStore } from "@/store"

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)"

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

/** No motion when the system or the site's own switch says so; assumes so until a browser answers. */
export function useStill(): boolean {
  const reduced = useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(REDUCED_MOTION).matches, () => true)
  return !usePreferencesStore((s) => s.pageMotion) || reduced
}
