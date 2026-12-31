/**
 * Home — live/baked layout, or `?j=<short_id>` demo.
 * Default view is the fish tank when capable; `?v=text` is the story view
 * (components/story). Both open the same ChatPanel as a dock.
 */

import { useCallback, useEffect, useMemo } from "react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { LayoutRenderer } from "@/render/LayoutRenderer"
import { unfoldAround } from "@/render/dagLevels"
import { usePageLayout } from "@/hooks/usePageLayout"
import { sceneFromLayout } from "@/fish/sceneFromLayout"
import { FishTankStage } from "@/components/FishTankStage"
import { FishTankErrorBoundary } from "@/components/FishTankErrorBoundary"
import { StoryView } from "@/components/story/StoryView"
import { ViewSwitch } from "@/components/ViewSwitch"
import { LandscapeGate } from "@/components/fish/LandscapeGate"
import { usePhonePortrait } from "@/hooks/usePhonePortrait"
import { fishBus } from "@/fish/fishBus"
import { useFishTankStore, useLayoutStore } from "@/store"
import {
  prefersReducedMotion,
  probeWebGL2,
  resolveViewMode,
  shouldGateOrientation,
} from "@/routes/viewMode"
import { VISUALS } from "@/visuals/resolve"
import type { LayoutLoadResult } from "@/content/loadLayout"
import type { DemoSearch } from "@/router"

/** Block types the story tells itself, and where on the page it does. */
const TOLD_AT: Record<string, string> = { hero: "#story-top", fishTank: "#projects-title" }

export { resolveViewMode } from "@/routes/viewMode"

function sourceLabel(data: LayoutLoadResult): string {
  const mode = data.layout?.meta?.mode
  if (mode === "scoped") return "live · scoped GenUI"
  if (mode === "template") return "live · template"
  if (mode === "showcase") {
    return data.shortId ? `demo · j=${data.shortId}` : "demo · showcase"
  }
  switch (data.source) {
    case "fragments":
      return data.fragments?.length
        ? `live · fragments (${data.fragments.length})`
        : "live · fragments"
    case "bake":
      return data.shortId ? `bake · j=${data.shortId}` : "bake"
    case "live":
      return mode ? `live · ${mode}` : "live"
    default:
      return `snapshot · ${data.layout.meta.generatedAt}`
  }
}

/** `/` route component: resolves the active layout (live/baked/`?j=` demo) and renders it as the fish tank or the story per `?v=`. See file header. */
export function HomePage() {
  const navigate = useNavigate({ from: "/" })
  const search = useSearch({ from: "/" })
  const { j, v, f, scrollTo } = search
  const { data, layout, isLoading, settled } = usePageLayout(j)

  const scene = useMemo(() => sceneFromLayout(layout), [layout])
  const caps = useMemo(
    () => ({
      webgl2: probeWebGL2(),
      reducedMotion: prefersReducedMotion(),
    }),
    [],
  )
  const mode = resolveViewMode({ v }, caps, scene.fish.length, scene.hasAuthoredTank)

  // Say why the tank was skipped, unless the visitor asked for text. A silent
  // fallback reads as a broken 3D button (design review 2026-11-04, P1).
  // Reduced motion only changes the default: `?v=tank` is the explicit opt-in
  // (resolveViewMode), so that notice offers it. No WebGL2 has no override.
  const fallbackNotice: { text: string; offerTank: boolean } | null =
    mode === "text" && v !== "text"
      ? !caps.webgl2
        ? { text: "3D isn't available in this browser, so you're seeing the story view.", offerTank: false }
        : caps.reducedMotion
          ? { text: "Showing the story view to respect your reduced-motion setting.", offerTank: true }
          : null
      : null

  // Landscape gate: a portrait phone answers before any WebGL mounts.
  const phonePortrait = usePhonePortrait()
  const orientationAck = useFishTankStore((s) => s.orientationAck)
  const gateTank = shouldGateOrientation(mode, {
    phonePortrait,
    acknowledged: orientationAck,
  })
  useEffect(() => {
    // Landscape (or desktop) once seen counts as the answer, so rotating
    // back to portrait mid-dive never yanks the visitor out of the tank.
    if (mode === "tank" && !phonePortrait) {
      useFishTankStore.getState().ackOrientation()
    }
  }, [mode, phonePortrait])

  const demoSearch: DemoSearch = {
    ...(j ? { j } : {}),
    ...(v ? { v } : {}),
    ...(f ? { f } : {}),
  }

  useEffect(() => {
    useFishTankStore.getState().setFocus(f ?? null)
  }, [f])

  useEffect(() => {
    function pick({ slug }: { slug: string }) {
      void navigate({
        to: "/",
        search: (prev) => ({ ...(prev || {}), f: slug }),
        replace: true,
        resetScroll: false,
      })
    }
    function release() {
      void navigate({
        to: "/",
        search: (prev) => {
          const next = { ...(prev || {}) }
          delete next.f
          return next
        },
        replace: true,
        resetScroll: false,
      })
    }
    fishBus.on("fish:pick", pick)
    fishBus.on("fish:release", release)
    return () => {
      fishBus.off("fish:pick", pick)
      fishBus.off("fish:release", release)
    }
  }, [navigate])

  // Chat view-actions encode the block id in `?scrollTo=`; wait until the
  // page has settled and mounted `[data-block-id]` before scrolling, then
  // drop the param so this doesn't re-fire. A block the story skips or folds
  // is asked for here, so it shows from now on.
  useEffect(() => {
    if (!scrollTo || mode !== "text" || !settled) return
    const block = layout?.blocks?.find((b) => b.id === scrollTo)
    if (!block) return
    const told = Object.hasOwn(TOLD_AT, block.type)
    const target = told ? TOLD_AT[block.type] : `[data-block-id="${CSS.escape(scrollTo)}"]`
    if (!told) useLayoutStore.getState().showBlocks([scrollTo])

    let cancelled = false
    let raf = 0
    let attempts = 0
    const maxAttempts = 60

    const clearScrollTo = () => {
      void navigate({
        to: "/",
        search: (prev) => {
          const next = { ...(prev || {}) }
          delete next.scrollTo
          return next
        },
        replace: true,
        resetScroll: false,
      })
    }

    const tryScroll = () => {
      if (cancelled) return
      const el = document.querySelector(target)
      if (el) {
        unfoldAround(el)
        el.scrollIntoView({ behavior: "smooth", block: "center" })
        clearScrollTo()
        return
      }
      attempts += 1
      if (attempts < maxAttempts) {
        raf = requestAnimationFrame(tryScroll)
      } else {
        clearScrollTo()
      }
    }

    raf = requestAnimationFrame(tryScroll)
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
    }
  }, [scrollTo, mode, navigate, layout, settled])

  const setView = useCallback(
    (next: "tank" | "text") =>
      void navigate({
        to: "/",
        search: (prev) => ({ ...(prev || {}), v: next }),
        replace: true,
      }),
    [navigate],
  )

  // "Browse projects" inside the tank opens the same projects as a story.
  useEffect(() => {
    const onChrome = (chrome: "3d" | "flat") => setView(chrome === "flat" ? "text" : "tank")
    fishBus.on("view:chrome", onChrome)
    return () => fishBus.off("view:chrome", onChrome)
  }, [setView])

  const loading = isLoading ? (
    <p className="animate-pulse p-6 text-sm text-(--fg-muted)">Loading this version…</p>
  ) : null

  if (mode === "tank" && gateTank) {
    return (
      <LandscapeGate
        onContinue={() => useFishTankStore.getState().ackOrientation()}
        onText={() => setView("text")}
      />
    )
  }

  if (mode === "tank") {
    return (
      <FishTankErrorBoundary
        fallback={<div className="mx-auto max-w-[1180px] px-4 py-6"><LayoutRenderer layout={layout} themeMode="ask" /></div>}
      >
        {loading}
        <FishTankStage layout={layout} demoSearch={demoSearch} />
      </FishTankErrorBoundary>
    )
  }

  const source = [sourceLabel(data), data.audience ? `for ${data.audience}` : null].filter(Boolean).join(", ")

  return (
    <>
      {loading}
      <StoryView
        layout={layout}
        scene={scene}
        focus={f ?? null}
        settled={settled}
        tailored={Boolean(layout.meta?.tailored || j)}
        demoSearch={demoSearch}
        source={source}
        action={
          fallbackNotice ? (
            <p role="status" data-testid="tank-fallback-notice" className="story-notice">
              {fallbackNotice.text}
              {fallbackNotice.offerTank ? (
                <>
                  {" "}
                  <button type="button" onClick={() => setView("tank")}>Open the 3D tank anyway</button>
                </>
              ) : null}
            </p>
          ) : (
            <button type="button" className="story-cta" onClick={() => setView("tank")}>{VISUALS.story.tankCta}</button>
          )
        }
      />
      {fallbackNotice ? null : <ViewSwitch current="text" onChange={setView} />}
    </>
  )
}
