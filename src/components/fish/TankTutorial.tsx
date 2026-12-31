/**
 * TankTutorial — a short first-run tour of the aquarium, on ScrollCards.
 *
 * FishTankStage opens it once per device when the 3D tank first mounts
 * (preferences `tankTutorialSeen`, persisted), and again from
 * Scene controls → "Show tutorial". Wording follows the input: touch gets
 * tap / swipe / pinch, a mouse gets click / scroll / drag. Any way of
 * closing it (finish, skip, ✕, Escape) counts as seen.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import { X } from "lucide-react"
import { ScrollCards, type ScrollCard } from "@/components/ui/scroll-cards"
import { useFocusTrap } from "@/hooks/useFocusTrap"
import { VISUALS } from "@/visuals/resolve"
import { TourPicture } from "@/visuals/tour"

export interface TankTutorialProps {
  open: boolean
  onClose: () => void
}

function isCoarsePointer(): boolean {
  if (typeof matchMedia !== "function") return false
  try {
    return matchMedia("(pointer: coarse)").matches
  } catch {
    return false
  }
}

/** One picture and one line per card, worded for touch or mouse (design/visuals.yaml `tour`). */
function tourCards(touch: boolean): ScrollCard[] {
  return VISUALS.tour.map(({ id, title, ...words }) => ({
    id,
    title,
    art: <TourPicture id={id} />,
    body: touch ? words.touch : words.mouse,
  }))
}

/** First-run tour overlay: centred card on desktop, bottom sheet on phones. */
export function TankTutorial({ open, onClose }: TankTutorialProps) {
  const dialogRef = useRef<HTMLElement | null>(null)
  const [index, setIndex] = useState(0)
  const cards = useMemo(() => tourCards(isCoarsePointer()), [])
  useFocusTrap(open, dialogRef)

  // Every opening starts at the first card, with focus on the primary
  // action (Next). Runs after useFocusTrap's own first-element focus.
  useEffect(() => {
    if (!open) return
    setIndex(0)
    dialogRef.current?.querySelector<HTMLElement>(".ft-cta")?.focus({ preventScroll: true })
  }, [open])

  if (!open) return null

  return (
    <div className="ft-tutorial" data-testid="tank-tutorial">
      <section
        ref={dialogRef}
        className="ft-tutorial-card glass"
        role="dialog"
        aria-modal="true"
        aria-label="Tank tutorial"
      >
        <ScrollCards
          cards={cards}
          label="Tank tutorial"
          index={index}
          onIndexChange={setIndex}
          renderActions={({ isFirst, isLast, next, prev }) => (
            <>
              {isFirst ? (
                <button type="button" className="ft-btn" onClick={onClose}>
                  Skip
                </button>
              ) : (
                <button type="button" className="ft-btn" onClick={prev}>
                  Back
                </button>
              )}
              {isLast ? (
                <button type="button" className="ft-btn ft-cta" onClick={onClose}>
                  Start exploring
                </button>
              ) : (
                <button type="button" className="ft-btn ft-cta" onClick={next}>
                  Next
                </button>
              )}
            </>
          )}
        />
        {/* After the deck in DOM order (positioned top-right) so Tab reaches
            the cards and actions before ✕. */}
        <button
          type="button"
          className="ft-controls-close ft-tutorial-close"
          onClick={onClose}
          aria-label="Close tutorial"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </section>
    </div>
  )
}
