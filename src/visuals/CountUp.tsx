/** A metric that counts up to its authored text the first time it is seen. */

import { useEffect, useState } from "react"
import { metricAt } from "./metric"
import { VISUALS } from "./resolve"
import { usePlay } from "./usePlay"

const DURATION = VISUALS.motion.hero * VISUALS.motion.unitMs

export function CountUp({ value, className }: { value: string; className?: string }) {
  const [ref, play] = usePlay<HTMLSpanElement>()
  const [shown, setShown] = useState(value)
  const started = play === "live" || play === "resting"
  useEffect(() => {
    if (!started) {
      setShown(value)
      return
    }
    const start = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / DURATION)
      setShown(metricAt(value, 1 - (1 - t) ** 3))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [started, value])
  return (
    <span ref={ref} className={className} style={{ fontVariantNumeric: "tabular-nums" }}>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{value}</span>
    </span>
  )
}
