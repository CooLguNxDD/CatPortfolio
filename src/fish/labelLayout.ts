/** Which name tags may show, so they never pile up on each other (pure). */
export interface LabelBox {
  /** Centre x and top y in pixels. */
  x: number
  y: number
  width: number
  height: number
  /** Lower wins the space. */
  rank: number
}

/** True per box that keeps its place; a later-ranked box that would overlap gives way. */
export function pickLabels(boxes: readonly LabelBox[], gap = 4): boolean[] {
  const keep = boxes.map(() => false)
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a]!.rank - boxes[b]!.rank || a - b)
  const placed: LabelBox[] = []
  for (const i of order) {
    const b = boxes[i]!
    const clash = placed.some(
      (p) => Math.abs(p.x - b.x) < (p.width + b.width) / 2 + gap && b.y < p.y + p.height + gap && p.y < b.y + b.height + gap,
    )
    if (clash) continue
    keep[i] = true
    placed.push(b)
  }
  return keep
}
