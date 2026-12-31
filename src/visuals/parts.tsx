/** Small SVG parts shared by the project scenes. Static by default; CSS adds the motion. */

import type { CSSProperties, ReactNode } from "react"
import type { DomainIdType } from "@/content/schema"

/** Stagger slot for a scene part (`--i` × the stagger token). */
export function slot(i: number): CSSProperties {
  return { "--i": i } as CSSProperties
}

/** A line with one packet travelling along it. */
export function Flow({ d, i = 0, wide = false }: { d: string; i?: number; wide?: boolean }) {
  return (
    <>
      <path className="sc-line sc-draw" d={d} pathLength={1} style={slot(i)} />
      <path className={wide ? "sc-packet sc-packet--wide" : "sc-packet"} d={d} pathLength={100} style={slot(i)} />
    </>
  )
}

/** Rounded node with a centred word. */
export function Node({ x, y, w, h = 34, i = 0, solid = false, children }: {
  x: number; y: number; w: number; h?: number; i?: number; solid?: boolean; children: ReactNode
}) {
  return (
    <g className="sc-pop" style={slot(i)}>
      <rect className={solid ? "sc-solid" : "sc-box"} x={x - w / 2} y={y - h / 2} width={w} height={h} rx={h / 2} />
      <text className={solid ? "sc-word sc-word--on" : "sc-word"} x={x} y={y + 5.5} textAnchor="middle">{children}</text>
    </g>
  )
}

/** Cat face, centred on (x, y); `s` is half its width. */
export function CatHead({ x, y, s, i = 0 }: { x: number; y: number; s: number; i?: number }) {
  return (
    <g className="sc-pop" style={slot(i)}>
      <g transform={`translate(${x} ${y}) scale(${s / 30})`}>
        <path className="sc-solid" d="M-28 -30 L-12 -20 Q0 -24 12 -20 L28 -30 L29 2 Q28 26 0 26 Q-28 26 -29 2 Z" />
        <g className="sc-blink">
          <ellipse className="sc-hole" cx="-11" cy="2" rx="4" ry="5.5" />
          <ellipse className="sc-hole" cx="11" cy="2" rx="4" ry="5.5" />
        </g>
        <path className="sc-hole-line" d="M-5 13 Q-2.5 16 0 13 Q2.5 16 5 13" />
      </g>
    </g>
  )
}

/** Side views by domain, all facing left in a 100 × 64 box. Same animals as the 3D tank. */
const FISH: Record<DomainIdType, { tail: string; body: string; detail: string; eye: [number, number] }> = {
  ai: {
    tail: "M70 31 Q86 27 99 33 Q86 33 70 34 Z",
    body: "M6 32 C20 27 28 6 54 1 C49 17 60 26 74 31 L74 34 C60 38 49 47 54 63 C28 58 20 37 6 32 Z",
    detail: "M24 32 C36 27 50 28 64 32 C50 36 36 37 24 32 Z",
    eye: [17, 29],
  },
  devops: {
    tail: "M74 28 L97 9 Q90 30 98 52 L74 38 Z",
    body: "M3 33 C18 15 40 13 46 14 L58 0 Q59 12 64 19 C72 23 76 27 78 32 C70 42 58 47 48 48 L38 62 Q36 53 38 48 C22 47 10 41 3 33 Z",
    detail: "M8 37 C26 45 54 44 74 35 C62 45 50 47 38 47 C24 46 14 42 8 37 Z",
    eye: [17, 28],
  },
  mobile: {
    tail: "M70 32 Q84 14 95 17 Q89 32 95 48 Q84 50 70 32 Z",
    body: "M5 33 C12 13 26 9 34 9 Q46 0 60 13 C70 19 74 27 75 32 C72 42 64 50 52 53 Q42 63 34 55 C18 53 9 43 5 33 Z",
    detail: "M27 10 Q34 32 27 54 L36 55 Q43 32 36 8 Z M54 11 Q61 32 54 52 L61 47 Q67 32 61 14 Z",
    eye: [16, 29],
  },
  platform: {
    tail: "M80 36 L95 31 L93 42 Z",
    body: "M4 30 Q6 20 17 22 Q24 25 27 29 C34 13 66 9 82 36 Q74 44 66 45 L74 58 Q60 57 55 47 L42 47 Q34 62 18 62 Q24 50 31 44 Q24 40 18 39 Q6 40 4 30 Z",
    detail: "M31 34 C40 20 62 18 74 35 Q54 42 31 34 Z",
    eye: [12, 28],
  },
}

/** Animal for a domain in a 100 × 64 box; colour comes from `--scene-accent`. */
export function FishShape({ species }: { species: DomainIdType }) {
  const f = FISH[species] ?? FISH.platform
  return (
    <g>
      <path className="fish-tail" d={f.tail} />
      <path className="fish-body" d={f.body} />
      <path className="fish-detail" d={f.detail} />
      <circle className="fish-eye" cx={f.eye[0]} cy={f.eye[1]} r="2.6" />
    </g>
  )
}
