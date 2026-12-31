/**
 * The caught fish's panel: the project's moving picture, then its few words.
 * No full-screen scrim, so the fish stays visible next to it.
 *
 * Dock position tracks the canvas-local anchor the WebGL loop publishes on
 * `fish:anchor` (see fish/fishBus.ts), a 60fps observation while the camera
 * eases onto a freshly picked fish.
 */

import { useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, X } from "lucide-react"
import type { FishSpecimenInput } from "@/blocks/fishTankLayout"
import { ProjectWords } from "@/components/project/ProjectWords"
import { cn } from "@/lib/utils"
import { fishBus, type FishAnchor } from "@/fish/fishBus"
import { createFrameChannel } from "@/fish/frameChannel"
import { useFocusTrap } from "@/hooks/useFocusTrap"
import { ProjectScene, sceneAccent } from "@/visuals/ProjectScene"

export interface FishDossierProps {
  fish: FishSpecimenInput | null
  index?: number
  total?: number
  onClose: () => void
  onPrev?: () => void
  onNext?: () => void
  className?: string
}

/** Panel geometry, kept here so the clamp and the CSS agree. */
const PANEL_W = 440
const PANEL_H = 700
const MARGIN = 16
/** Below this canvas width the panel is a sheet at the bottom. */
const DOCK_MIN_W = 900

function Panel({ fish, index, total, onClose, onPrev, onNext }: Required<Omit<FishDossierProps, "className" | "fish" | "onPrev" | "onNext">> & Pick<FishDossierProps, "onPrev" | "onNext"> & { fish: FishSpecimenInput }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="ft-panel-bar">
        {total > 1 ? (
          <>
            <button type="button" onClick={onPrev} title="Previous project (←)" aria-label="Previous project"><ChevronLeft aria-hidden="true" /></button>
            <span>{index} of {total}</span>
            <button type="button" onClick={onNext} title="Next project (→)" aria-label="Next project"><ChevronRight aria-hidden="true" /></button>
          </>
        ) : null}
        <button type="button" className="ft-panel-close" onClick={onClose} title="Let it swim (Esc)" aria-label="Release fish"><X aria-hidden="true" /></button>
      </div>
      <div className="ft-panel-stage"><ProjectScene fish={fish} /></div>
      <ProjectWords
        fish={fish}
        open={open}
        onToggle={() => setOpen(!open)}
        onAsk={(prompt) => fishBus.emit("ask:open", { prompt })}
        onTag={(tag) => fishBus.emit("filter:query", tag)}
        titleId="ft-dossier-title"
      />
    </>
  )
}

/** Panel beside the fish the visitor picked. */
export function FishDossier({ fish, index = 1, total = 1, onClose, onPrev, onNext, className }: FishDossierProps) {
  const open = Boolean(fish)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const leadRef = useRef<HTMLSpanElement | null>(null)

  useFocusTrap(open, sheetRef)

  useEffect(() => {
    const channel = createFrameChannel(fishBus, "fish:anchor", null)
    return channel.subscribe((anchor: FishAnchor | null) => {
      const root = rootRef.current
      const sheet = sheetRef.current
      const lead = leadRef.current
      if (!root || !sheet) return

      if (!anchor || anchor.w <= DOCK_MIN_W) {
        root.dataset.docked = "false"
        for (const el of [sheet, lead]) el?.removeAttribute("style")
        return
      }
      root.dataset.docked = "true"

      // Always on the right, level with the fish as far as the canvas allows.
      const width = Math.min(PANEL_W, anchor.w - MARGIN * 2)
      const height = Math.min(PANEL_H, anchor.h - MARGIN * 2)
      const left = anchor.w - width - MARGIN
      const top = Math.min(Math.max(MARGIN, anchor.y - height / 2), anchor.h - height - MARGIN)
      Object.assign(sheet.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, maxHeight: `${height}px` })

      if (!lead) return
      const from = anchor.x + anchor.r
      const y = Math.min(Math.max(anchor.y, top + MARGIN), top + height - MARGIN)
      Object.assign(lead.style, { left: `${from}px`, top: `${y}px`, width: `${Math.max(0, left - from)}px` })
    })
  }, [])

  return (
    <div
      ref={rootRef}
      className={cn("ft-modal", open && "ft-modal--open", className)}
      style={fish ? sceneAccent(fish.species) : undefined}
      role="dialog"
      aria-modal={open}
      aria-hidden={!open}
      aria-labelledby="ft-dossier-title"
      data-open={open ? "true" : "false"}
      data-docked="false"
    >
      <span ref={leadRef} className="ft-lead-line" aria-hidden />
      {fish ? (
        <div ref={sheetRef} className="ft-sheet">
          <Panel key={fish.slug} fish={fish} index={index} total={total} onClose={onClose} onPrev={onPrev} onNext={onNext} />
        </div>
      ) : null}
    </div>
  )
}
