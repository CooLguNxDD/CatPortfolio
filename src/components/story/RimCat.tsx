/** The cat on the rim: watches the pointer, flicks its tail. Decorative. */

import { useEffect, useRef } from "react"
import { prefersReducedMotion } from "@/routes/viewMode"

/** How far the pupils travel, in drawing units. */
const REACH = { x: 4.5, y: 4 }

export function RimCat() {
  const ref = useRef<SVGSVGElement | null>(null)
  useEffect(() => {
    const svg = ref.current
    if (!svg || prefersReducedMotion()) return
    let raf = 0
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const box = svg.getBoundingClientRect()
        const dx = e.clientX - (box.left + box.width * 0.4)
        const dy = e.clientY - (box.top + box.height * 0.4)
        const len = Math.hypot(dx, dy) || 1
        svg.style.setProperty("--look-x", `${(dx / len) * REACH.x}px`)
        svg.style.setProperty("--look-y", `${(dy / len) * REACH.y}px`)
      })
    }
    window.addEventListener("pointermove", onMove, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("pointermove", onMove)
    }
  }, [])
  return (
    <svg ref={ref} className="rim-cat" viewBox="0 0 260 210" aria-hidden="true">
      <path className="rim-cat-tail" d="M196 176 C236 176 250 150 238 126 C230 110 240 96 252 92" />
      <path className="rim-cat-fur" d="M52 200 C40 150 60 112 104 108 C160 102 206 130 210 200 Z" />
      <path className="rim-cat-fur" d="M42 30 L70 52 Q98 42 126 52 L156 28 L158 92 Q156 140 99 140 Q42 140 40 92 Z" />
      <path className="rim-cat-ear" d="M50 46 L66 58 L52 74 Z M148 44 L132 58 L146 74 Z" />
      <g className="rim-cat-eyes">
        <ellipse className="rim-cat-eye" cx="74" cy="92" rx="13" ry="14" />
        <ellipse className="rim-cat-eye" cx="124" cy="92" rx="13" ry="14" />
        <g className="rim-cat-pupils">
          <ellipse cx="74" cy="93" rx="5" ry="9.5" />
          <ellipse cx="124" cy="93" rx="5" ry="9.5" />
        </g>
      </g>
      <path className="rim-cat-nose" d="M95 112 h8 l-4 5 Z" />
      <path className="rim-cat-fur" d="M66 168 q0 -14 14 -14 t14 14 v30 q0 10 -14 10 t-14 -10 Z M112 170 q0 -14 14 -14 t14 14 v28 q0 10 -14 10 t-14 -10 Z" />
    </svg>
  )
}
