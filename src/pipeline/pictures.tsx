/**
 * The two pictures beside the walkthrough. Pure drawings of (content, step):
 * the pack grows with every stage of Act 1, the request moves along the hops of
 * Act 2. Everything already on screen stays, so any step reads as a still image.
 */

import type { CSSProperties, ReactNode } from "react"
import type { PipelineContent } from "@/content/pipelineSchema"
import { wrapOnce } from "@/blocks/flowLayout"
import { FishShape } from "@/visuals/parts"
import type { DomainIdType } from "@/content/schema"
import { stopIcon } from "./icons"
import type { PipelineLeg } from "./timeline"

const BOX = "0 0 480 340"

/** A part of the pack: faint until its stage, bright while it is made, then done. */
function Part({ of, stages, step, children }: { of: string; stages: readonly { id: string }[]; step: number; children: ReactNode }) {
  const at = stages.findIndex((s) => s.id === of)
  return <g className="pl-part" data-state={["done", "now", "ahead"][Math.sign(at - step) + 1]}>{children}</g>
}

const lines = (x: number, y: number, widths: number[], gap = 15) =>
  widths.map((w, i) => <rect key={i} className="pl-line" x={x} y={y + i * gap} width={w} height="6" rx="3" />)

/** "3.7 / 5" as a share of the dial. */
function share(fit: string): number {
  const [value, of] = fit.split("/").map(Number.parseFloat)
  return of > 0 && value >= 0 ? Math.min(1, value / of) : 0
}

const DIAL = "M58 262 A56 56 0 0 1 170 262"

export function PackPicture({ content, step }: { content: PipelineContent; step: number }) {
  const { fit, specimens } = content.tailor.recordedRun
  const part = { step, stages: content.tailor.stages }
  return (
    <svg viewBox={BOX} className="pl-picture" aria-hidden="true">
      <Part of="track" {...part}>
        <rect className="pl-folder" x="8" y="14" width="464" height="312" rx="26" />
        <circle className="pl-fill" cx="452" cy="32" r="17" />
        <path className="pl-tick" d="M444 32 l6 6 l10 -12" />
      </Part>

      <Part of="ingest" {...part}>
        <rect className="pl-sheet" x="34" y="42" width="160" height="150" rx="12" />
        {lines(52, 100, [118, 124, 96, 118, 70])}
      </Part>
      <Part of="signals" {...part}>
        <rect className="pl-fill" x="52" y="58" width="92" height="12" rx="6" />
        <rect className="pl-fill pl-soft" x="52" y="78" width="62" height="10" rx="5" />
      </Part>
      <Part of="liveness" {...part}>
        <circle className="pl-ring" cx="174" cy="62" r="9" />
        <circle className="pl-live" cx="174" cy="62" r="6" />
      </Part>
      <Part of="fit" {...part}>
        <path className="pl-dial" d={DIAL} />
        <path className="pl-dial pl-dial--on" d={DIAL} pathLength={1} style={{ "--share": share(fit) } as CSSProperties} />
        <text className="pl-score" x="114" y="262" textAnchor="middle">{fit.split("/")[0].trim()}</text>
        <text className="pl-word" x="114" y="288" textAnchor="middle">of {fit.split("/")[1]?.trim()}</text>
      </Part>

      <Part of="bake" {...part}>
        <path className="pl-wire" d="M196 116 C214 116 214 104 232 104" />
        <rect className="pl-water" x="234" y="42" width="214" height="124" rx="16" />
        {specimens.map((s, i) => (
          <g
            key={s.slug}
            className="pl-fish"
            data-lit={s.highlighted}
            transform={`translate(${250 + (i % 2) * 104} ${56 + Math.floor(i / 2) * 50}) scale(0.74)`}
          >
            <FishShape species={s.slug.replace("weltel-", "") as DomainIdType} />
          </g>
        ))}
      </Part>
      <Part of="links" {...part}>
        <rect className="pl-fill" x="300" y="154" width="82" height="26" rx="13" />
        <text className="pl-word pl-word--on" x="341" y="172" textAnchor="middle">?j= link</text>
      </Part>

      <Part of="resume" {...part}>
        <path className="pl-wire" d="M196 176 C240 176 216 246 252 246" />
        <rect className="pl-sheet" x="254" y="196" width="88" height="112" rx="10" />
        <circle className="pl-fill pl-soft" cx="274" cy="216" r="8" />
        {lines(290, 212, [36], 12)}
        {lines(266, 234, [62, 54, 62, 40], 12)}
      </Part>
      <Part of="resume-pdf" {...part}>
        <rect className="pl-fill" x="286" y="284" width="66" height="24" rx="12" />
        <text className="pl-word pl-word--on" x="319" y="301" textAnchor="middle">1 page</text>
      </Part>
      <Part of="cover" {...part}>
        <rect className="pl-sheet" x="362" y="212" width="90" height="66" rx="10" />
        <path className="pl-flap" d="M366 220 L407 250 L448 220" />
      </Part>
    </svg>
  )
}

const NODE = { r: 27, icon: 26, top: 104, bottom: 214, edge: 46, width: 480 }

export function RoutePicture({ content, hop, leg }: { content: PipelineContent; hop: number; leg: PipelineLeg }) {
  const { hops } = content.serve
  const gap = (NODE.width - 2 * NODE.edge) / Math.max(1, hops.length - 1)
  const at = hops.map((_, i) => ({ x: NODE.edge + i * gap, y: i % 2 ? NODE.bottom : NODE.top }))
  const here = at[hop]
  const back = leg === "back"
  return (
    <svg viewBox={BOX} className="pl-picture pl-route" data-leg={leg} aria-hidden="true">
      {at.slice(1).map((b, i) => (
        <path
          key={hops[i].id}
          className="pl-hop-line"
          data-on={back || i < hop}
          data-returned={back && i >= hop}
          d={`M${at[i].x} ${at[i].y} L${b.x} ${b.y}`}
        />
      ))}
      {hops.map((h, i) => {
        const Icon = stopIcon(h.id)
        const above = i % 2 === 0
        const words = wrapOnce(h.role, 11)
        const y = above ? at[i].y - NODE.r - 12 - (words.length - 1) * 17 : at[i].y + NODE.r + 22
        return (
          <g key={h.id} className="pl-hop" data-now={i === hop} data-on={back || i <= hop}>
            <circle cx={at[i].x} cy={at[i].y} r={NODE.r} />
            <Icon x={at[i].x - NODE.icon / 2} y={at[i].y - NODE.icon / 2} width={NODE.icon} height={NODE.icon} />
            {words.map((w, n) => (
              <text key={w} className="pl-word" x={at[i].x} y={y + n * 17} textAnchor={i === 0 ? "start" : i === hops.length - 1 ? "end" : "middle"} dx={i === 0 ? -NODE.r : i === hops.length - 1 ? NODE.r : 0}>{w}</text>
            ))}
          </g>
        )
      })}
      <circle className="pl-packet" r={NODE.r + 7} style={{ transform: `translate(${here.x}px, ${here.y}px)` }} />
    </svg>
  )
}
