/**
 * The pictures. Each is a complete static drawing in a 480 × 320 box; classes
 * from visuals.css animate it into that state. Add a kind in
 * content/visualsSchema.ts, draw it here, register it in registry.ts.
 */

import type { FishSpecimenInput } from "@/blocks/fishTankLayout"
import type { DomainIdType } from "@/content/schema"
import type { SceneKind, SceneOf } from "@/content/visualsSchema"
import { fan, link, podLoad, scatter, spread } from "./geometry"
import { CatHead, FishShape, Flow, Node, slot } from "./parts"

export interface KindProps<K extends SceneKind> {
  spec: SceneOf<K>
  count: number
}

/** Model providers → one hub → every tool. */
export function HubScene({ spec, count }: KindProps<"hub">) {
  const hub = { x: 214, y: 160 }
  const dots = fan(count, hub)
  const calls = [4, 15, 27, 38].filter((n) => n < dots.length)
  return (
    <>
      {spread(spec.sources.length, 70, 250).map((y, i) => (
        <g key={spec.sources[i]}>
          <Flow d={link({ x: 112, y }, { x: hub.x - 34, y: hub.y })} i={i * 3} />
          <Node x={66} y={y} w={92} i={i}>{spec.sources[i]}</Node>
        </g>
      ))}
      {calls.map((n, i) => (
        <Flow key={n} d={`M${hub.x + 34} ${hub.y} L${dots[n].x} ${dots[n].y}`} i={i * 4 + 2} />
      ))}
      {dots.map((p, i) => (
        <circle key={i} className={calls.includes(i) ? "sc-dot sc-dot--call sc-pop" : "sc-dot sc-pop"} cx={p.x} cy={p.y} r="6.5" style={slot(4 + i / 3)} />
      ))}
      <g className="sc-pop" style={slot(2)}>
        <circle className="sc-solid" cx={hub.x} cy={hub.y} r="36" />
        <text className="sc-word sc-word--on sc-word--big" x={hub.x} y={hub.y + 7} textAnchor="middle">{spec.hub}</text>
      </g>
    </>
  )
}

/** Ten slabs of spend; the saved share lifts off, own runners take the jobs. */
export function CutScene({ spec, count }: KindProps<"cut">) {
  const slabs = 10
  const gone = Math.max(1, Math.round(count / slabs))
  return (
    <>
      {Array.from({ length: slabs }, (_, i) => {
        const cut = i < gone
        return (
          <rect
            key={i}
            className={cut ? "sc-ghost sc-lift" : "sc-solid sc-rise"}
            x="46" y={34 + i * 23.5} width="150" height="17" rx="6"
            style={slot(cut ? gone - i : slabs - i)}
          />
        )
      })}
      <text className="sc-note" x="121" y="298" textAnchor="middle">{spec.before}</text>
      {spread(3, 74, 226).map((y, i) => (
        <g key={y}>
          <Flow d={link({ x: 204, y: 34 + (gone + i * 2) * 23.5 + 8 }, { x: 302, y })} i={i * 4 + 6} />
          <g className="sc-pop" style={slot(8 + i)}>
            <rect className="sc-box" x="304" y={y - 27} width="136" height="54" rx="12" />
            <circle className="sc-led" cx="326" cy={y} r="5.5" style={slot(i * 3)} />
            <rect className="sc-track" x="344" y={y - 4} width="78" height="8" rx="4" />
            <rect className="sc-solid sc-job" x="344" y={y - 4} width="78" height="8" rx="4" style={slot(i * 5)} />
          </g>
        </g>
      ))}
      <text className="sc-note" x="372" y="298" textAnchor="middle">{spec.after}</text>
    </>
  )
}

const BUBBLES = [
  { mine: true, y: 58, w: 66 },
  { mine: false, y: 94, w: 78 },
  { mine: true, y: 130, w: 50 },
  { mine: false, y: 166, w: 70 },
]

function Phone({ x, label, flip }: { x: number; label: string; flip: boolean }) {
  return (
    <g>
      <rect className="sc-box" x={x} y="22" width="126" height="248" rx="22" />
      <rect className="sc-track" x={x + 46} y="32" width="34" height="6" rx="3" />
      {BUBBLES.map((b, i) => {
        const right = b.mine !== flip
        return (
          <rect
            key={b.y}
            className={b.mine ? "sc-solid sc-pop" : "sc-soft sc-pop"}
            x={right ? x + 114 - b.w : x + 12} y={b.y} width={b.w} height="26" rx="13"
            style={slot(i * 6 + (flip === b.mine ? 3 : 0))}
          />
        )
      })}
      <g>
        <rect className="sc-soft" x={x + 12} y="202" width="50" height="26" rx="13" />
        {[0, 1, 2].map((d) => (
          <circle key={d} className="sc-typing" cx={x + 27 + d * 10} cy="215" r="3" style={slot(d * 3)} />
        ))}
      </g>
      <text className="sc-note" x={x + 63} y="298" textAnchor="middle">{label}</text>
    </g>
  )
}

/** Two phones, one live conversation. */
export function ChatScene({ spec }: KindProps<"chat">) {
  return (
    <>
      <Flow d="M160 118 C196 118 196 150 214 150" />
      <Flow d="M266 150 C284 150 284 118 320 118" i={8} />
      <Flow d="M320 194 C284 194 284 166 266 166" i={16} />
      <Flow d="M214 166 C196 166 196 194 160 194" i={24} />
      <Phone x={32} label={spec.left} flip={false} />
      <Phone x={322} label={spec.right} flip />
      <Node x={240} y={158} w={98} h={40} i={2} solid>{spec.hub}</Node>
    </>
  )
}

/** Every gateway goes through the new adapter; the old one is struck out. */
export function SwitchboardScene({ spec, count }: KindProps<"switchboard">) {
  const ys = spread(Math.max(1, count), 48, 246)
  return (
    <>
      <Flow d="M92 147 L196 147" />
      {ys.map((y, i) => (
        <g key={y}>
          <Flow d={link({ x: 248, y: 147 }, { x: 368, y })} i={i * 3 + 3} />
          <g className="sc-pop" style={slot(5 + i)}>
            <path className="sc-box" d={`M382 ${y - 17} h52 a10 10 0 0 1 10 10 v14 a10 10 0 0 1 -10 10 h-36 l-12 9 v-9 h-4 a10 10 0 0 1 -10 -10 v-14 a10 10 0 0 1 10 -10 Z`} />
            {[0, 1, 2].map((d) => <circle key={d} className="sc-dot--call sc-typing" cx={396 + d * 13} cy={y} r="3.4" style={slot(i * 2 + d)} />)}
          </g>
        </g>
      ))}
      <CatHead x={62} y={147} s={30} />
      <g className="sc-pop" style={slot(3)}>
        <rect className="sc-solid" x="196" y="38" width="52" height="218" rx="18" />
        <text className="sc-word sc-word--on sc-word--big" transform="translate(229 147) rotate(-90)" textAnchor="middle">{spec.to}</text>
      </g>
      <g>
        <text className="sc-note" x="222" y="298" textAnchor="middle">{spec.from}</text>
        <path className="sc-strike sc-draw" d="M188 293 L256 293" pathLength={1} style={slot(10)} />
      </g>
    </>
  )
}

const HEX = "M0 -66 L57 -33 L57 33 L0 66 L-57 33 L-57 -33 Z"

/** Sites hop from the old cluster to the new one. */
export function MigrateScene({ spec }: KindProps<"migrate">) {
  const cells = [[-26, -18], [2, -18], [-26, 10], [2, 10]]
  return (
    <>
      <Flow d="M130 74 C200 8 280 8 350 74" wide />
      <Flow d="M150 116 C210 74 270 74 330 116" i={14} wide />
      {[{ x: 98, name: spec.from, on: false }, { x: 382, name: spec.to, on: true }].map((c, k) => (
        <g key={c.name}>
          <g className="sc-pop" style={slot(k * 5)}>
            <path className={c.on ? "sc-box sc-box--on" : "sc-ghost"} d={HEX} transform={`translate(${c.x} 124)`} />
          </g>
          {cells.map(([dx, dy], i) => (
            <rect
              key={i}
              className={c.on ? "sc-solid sc-pop" : i < 2 ? "sc-soft" : "sc-ghost"}
              x={c.x + dx} y={124 + dy} width="22" height="22" rx="6"
              style={slot(8 + i * 5)}
            />
          ))}
          <text className="sc-word sc-word--big" x={c.x} y="216" textAnchor="middle">{c.name}</text>
        </g>
      ))}
      {spread(spec.layers.length, 88, 392).map((x, i) => (
        <Node key={spec.layers[i]} x={x} y={274} w={126} i={12 + i * 2}>{spec.layers[i]}</Node>
      ))}
    </>
  )
}

/** Pods follow the load curve; one switch picks the scaler. */
export function AutoscaleScene({ spec }: KindProps<"autoscale">) {
  const pods = podLoad(13, 7)
  const top = (n: number) => 288 - n * 25
  const x = (i: number) => 32 + i * 32.5
  const curve = pods.map((n, i) => `${i ? "L" : "M"}${x(i) + 13} ${top(n) - 14}`).join(" ")
  const w = 84
  return (
    <>
      <rect className="sc-track" x="28" y="18" width={w * spec.modes.length} height="34" rx="17" />
      <rect className="sc-solid sc-mode" x="28" y="18" width={w} height="34" rx="17" />
      {spec.modes.map((m, i) => (
        <text key={m} className="sc-word sc-word--halo" x={28 + w * (i + 0.5)} y="40.5" textAnchor="middle">{m}</text>
      ))}
      {pods.map((n, i) =>
        Array.from({ length: n }, (_, k) => (
          <rect key={`${i}-${k}`} className={k < 2 ? "sc-solid sc-rise" : "sc-soft sc-rise"} x={x(i)} y={288 - (k + 1) * 25} width="26" height="19" rx="6" style={slot(i + k)} />
        )),
      )}
      <path className="sc-curve sc-draw" d={curve} pathLength={1} style={slot(6)} />
      <rect className="sc-scan" x="28" y="66" width="4" height="226" rx="2" />
    </>
  )
}

/** A cloud of alerts becomes one thread. */
export function FunnelScene({ spec }: KindProps<"funnel">) {
  const dots = scatter(34, { x: 108, y: 146 }, 92, 116)
  const throat = { x: 286, y: 146 }
  return (
    <>
      {dots.filter((_, i) => i % 4 === 1).map((p, i) => (
        <Flow key={i} d={link({ x: Math.max(p.x, 60), y: p.y }, throat)} i={i * 3} />
      ))}
      {dots.map((p, i) => (
        <circle key={i} className={i % 4 === 1 ? "sc-dot sc-dot--call sc-pop" : "sc-dot sc-pop"} cx={p.x} cy={p.y} r={i % 3 ? 6 : 8.5} style={slot(i / 3)} />
      ))}
      <text className="sc-note" x="108" y="298" textAnchor="middle">{spec.from}</text>
      <g className="sc-pop" style={slot(10)}>
        <rect className="sc-box sc-box--on" x="290" y="58" width="158" height="176" rx="20" />
      </g>
      {[0, 1, 2].map((i) => (
        <g key={i} className="sc-pop" style={slot(13 + i * 3)}>
          <circle className="sc-solid" cx="316" cy={92 + i * 53} r="9" />
          <rect className="sc-soft" x="334" y={80 + i * 53} width={[92, 74, 84][i]} height="24" rx="10" />
        </g>
      ))}
      <path className="sc-line sc-draw" d="M316 104 V134 M316 157 V187" pathLength={1} style={slot(18)} />
      <text className="sc-note" x="369" y="298" textAnchor="middle">{spec.to}</text>
    </>
  )
}

/** Agent cats hand work along; the barrier waits for a person. */
export function GateScene({ spec }: KindProps<"gate">) {
  const xs = spread(spec.agents.length, 58, 236)
  return (
    <>
      {xs.slice(0, -1).map((x, i) => (
        <Flow key={x} d={`M${x + 32} 150 L${xs[i + 1] - 32} 150`} i={i * 6} />
      ))}
      <Flow d="M268 150 L320 150" i={12} />
      <Flow d="M340 150 L392 150" i={26} />
      {xs.map((x, i) => (
        <g key={spec.agents[i]}>
          <CatHead x={x} y={150} s={29} i={i * 3} />
          <text className="sc-note" x={x} y="206" textAnchor="middle">{spec.agents[i]}</text>
        </g>
      ))}
      <g className="sc-pop" style={slot(9)}>
        <rect className="sc-solid" x="324" y="92" width="12" height="126" rx="6" />
        <g className="sc-barrier"><rect className="sc-solid" x="324" y="124" width="12" height="64" rx="6" /></g>
      </g>
      <Node x={330} y={62} w={112} i={11} solid>{spec.gate}</Node>
      <g className="sc-pop" style={slot(13)}>
        <rect className="sc-box sc-box--on" x="394" y="118" width="70" height="64" rx="16" />
        <text className="sc-word" x="429" y="155.5" textAnchor="middle">{spec.target}</text>
      </g>
    </>
  )
}

/** Fallback: the animal and its own numbers, nothing invented. */
export function SpecimenScene({ fish }: { fish: FishSpecimenInput }) {
  const spots = [{ x: 96, y: 78 }, { x: 384, y: 96 }, { x: 330, y: 262 }]
  const metrics = (fish.metrics ?? []).filter((m) => m.value.length <= 12).slice(0, spots.length)
  return (
    <>
      <g className="sc-sway">
        <g transform="translate(118 84) scale(2.4)"><FishShape species={fish.species as DomainIdType} /></g>
      </g>
      {metrics.map((m, i) => (
        <g key={m.label} className="sc-pop" style={slot(3 + i * 3)}>
          <rect className="sc-box" x={spots[i].x - 66} y={spots[i].y - 27} width="132" height="54" rx="27" />
          <text className="sc-word" x={spots[i].x} y={spots[i].y - 2} textAnchor="middle">{m.value}</text>
          <text className="sc-tiny" x={spots[i].x} y={spots[i].y + 15} textAnchor="middle">{m.label.slice(0, 18)}</text>
        </g>
      ))}
    </>
  )
}
