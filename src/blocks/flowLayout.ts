/** Pure placement for the `flowAnim` block: a ring of pills wide enough for their words. */

export interface FlowPill {
  id: string
  /** One or two lines; long labels wrap once near the middle. */
  lines: string[]
  x: number
  y: number
  w: number
  h: number
}

/** Drawing box and type metrics, in SVG units. */
export const FLOW_BOX = { w: 480, h: 300, char: 8.4, pad: 32, line: 19, lineHeight: 34, wrapAt: 15, inset: 6 }

/** Wrap once at the space closest to the middle. */
export function wrapOnce(label: string, max = FLOW_BOX.wrapAt): string[] {
  if (label.length <= max) return [label]
  const spaces = [...label].flatMap((c, i) => (c === " " ? [i] : []))
  if (!spaces.length) return [label]
  const middle = label.length / 2
  const cut = spaces.reduce((best, i) => (Math.abs(i - middle) < Math.abs(best - middle) ? i : best))
  return [label.slice(0, cut), label.slice(cut + 1)]
}

/** Nodes on an ellipse, first one at the left, clockwise; pills never leave the box. */
export function flowPills(nodes: { id: string; label: string }[]): FlowPill[] {
  const { w: W, h: H, char, pad, line, lineHeight, inset } = FLOW_BOX
  return nodes.map((node, i) => {
    const lines = wrapOnce(node.label)
    const w = Math.min(W - 2 * inset, Math.max(...lines.map((l) => l.length)) * char + pad)
    const h = lineHeight + (lines.length - 1) * line
    const angle = Math.PI + (i / nodes.length) * Math.PI * 2
    const rx = W / 2 - w / 2 - inset
    const ry = H / 2 - h / 2 - inset
    return { id: node.id, lines, w, h, x: W / 2 + rx * Math.cos(angle), y: H / 2 + ry * Math.sin(angle) }
  })
}
