/** Moving pictures for the tank's first-run tour, one per card id. */

import type { ComponentType } from "react"
import type { DomainIdType } from "@/content/schema"
import type { Visuals } from "@/content/visualsSchema"
import { CatHead, FishShape, slot } from "./parts"
import { sceneAccent } from "./ProjectScene"
import { usePlay } from "./usePlay"
import "./visuals.css"

type TourId = Visuals["tour"][number]["id"]

function Swimmer({ species, x, y, s, i }: { species: DomainIdType; x: number; y: number; s: number; i: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} style={sceneAccent(species)}>
      <g className="sc-pop" style={slot(i)}><g className="sc-sway"><FishShape species={species} /></g></g>
    </g>
  )
}

const Water = ({ y }: { y: number }) => <path className="tour-water" d={`M0 ${y} q35 -12 70 0 t70 0 t70 0 t70 0 t70 0 V190 H0 Z`} />

/** Small, middle and big fish at growing depth. */
function Sizes() {
  return (
    <>
      <Water y={26} />
      <Swimmer species="mobile" x={34} y={46} s={0.5} i={0} />
      <Swimmer species="platform" x={112} y={78} s={0.75} i={3} />
      <Swimmer species="devops" x={200} y={78} s={1.15} i={6} />
    </>
  )
}

/** A fish goes under with the visitor. */
function Dive() {
  return (
    <>
      <Water y={70} />
      <CatHead x={262} y={48} s={24} />
      <g className="tour-dive"><Swimmer species="mobile" x={118} y={20} s={0.8} i={0} /></g>
      <path className="sc-curve sc-draw" pathLength={1} d="M66 40 V132 M48 114 L66 134 L84 114" />
    </>
  )
}

/** A pointer lands on a fish. */
function Pick() {
  return (
    <>
      <Water y={26} />
      <Swimmer species="ai" x={88} y={52} s={1.25} i={0} />
      <circle className="tour-ring" cx="160" cy="98" r="26" />
      <path className="tour-pointer" d="M160 98 L160 138 L170 129 L177 145 L184 142 L177 126 L190 125 Z" />
    </>
  )
}

/** The three buttons of the underwater bar. */
function Bar() {
  const icons = [
    "M-9 -9 H-2 V-2 H-9 Z M2 -9 H9 V-2 H2 Z M-9 2 H-2 V9 H-9 Z M2 2 H9 V9 H2 Z",
    "M-10 -9 L-4 -5 H4 L10 -9 V3 Q10 10 0 10 Q-10 10 -10 3 Z",
    "M-10 -5 H10 M-10 5 H10 M-3 -9 V-1 M4 1 V9",
  ]
  return (
    <>
      <Water y={26} />
      <Swimmer species="devops" x={52} y={40} s={0.55} i={0} />
      <Swimmer species="mobile" x={206} y={46} s={0.6} i={2} />
      <rect className="sc-track" x="68" y="108" width="184" height="56" rx="28" />
      {icons.map((d, i) => (
        <g key={d} className="sc-pop" style={slot(4 + i * 3)}>
          <circle className={i === 0 ? "sc-solid" : "sc-box"} cx={98 + i * 62} cy="136" r="21" />
          <path className={i === 0 ? "sc-hole-line" : "sc-curve tour-icon"} transform={`translate(${98 + i * 62} 136)`} d={d} />
        </g>
      ))}
    </>
  )
}

const PICTURES: Record<TourId, ComponentType> = { welcome: Sizes, dive: Dive, explore: Pick, find: Bar }

export function TourPicture({ id }: { id: TourId }) {
  const [ref, play] = usePlay<SVGSVGElement>()
  const Picture = PICTURES[id]
  return (
    <svg ref={ref} viewBox="0 0 320 180" className="scene tour" data-play={play} aria-hidden="true">
      <Picture />
    </svg>
  )
}
