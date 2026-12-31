/**
 * How much each project tag may say, so tags never pile up on each other, on
 * the controls or over the edge (pure). A tag that has no room for its name
 * shrinks to its animal before it gives way.
 */

/** 0 hidden · 1 the animal · 2 animal and name · 3 name and number. */
export type TagLevel = 0 | 1 | 2 | 3

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface TagBox {
  /** Centre in pixels. */
  x: number
  /** Where the box starts at level 1, 2 and 3: a taller one may sit higher (`liftTag`). */
  tops: readonly number[]
  /** Width and height at level 1, 2 and 3. */
  sizes: readonly (readonly [number, number])[]
  /** The most it would like to say. */
  want: TagLevel
  /** What it said a frame ago. */
  held: TagLevel
  /** Lower wins the space. */
  rank: number
}

/** Room asked for before a tag grows, and kept once it has: the difference stops flicker. */
export interface TagRoom {
  grow: number
  keep: number
}

export function tagRect(tag: TagBox, level: TagLevel): Rect | null {
  const size = tag.sizes[level - 1]
  const top = tag.tops[level - 1]
  if (!size || top === undefined) return null
  return { left: tag.x - size[0] / 2, top, right: tag.x + size[0] / 2, bottom: top + size[1] }
}

const near = (a: Rect, b: Rect, gap: number): boolean =>
  a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap

/**
 * Where a tag's top goes when the place under its fish is taken: just above
 * what is in the way, but never higher than `highest`, the fish itself.
 */
export function liftTag(box: Rect, highest: number, view: Rect, taken: readonly Rect[], gap: number): number {
  const height = box.bottom - box.top
  const floors = taken.filter((r) => box.left < r.right + gap && r.left < box.right + gap && r.top > highest + height && box.bottom + gap > r.top)
  const floor = Math.min(view.bottom, ...floors.map((r) => r.top))
  // One pixel more than asked, so rounding never makes the lifted place count as too close.
  const lifted = Math.min(box.top, floor - gap - 1 - height)
  return lifted < highest ? box.top : lifted
}

/** The level every tag gets, inside `view` and off the `taken` places. */
export function pickLevels(tags: readonly TagBox[], view: Rect, taken: readonly Rect[], room: TagRoom): TagLevel[] {
  const levels = tags.map((): TagLevel => 0)
  const order = tags.map((_, i) => i).sort((a, b) => tags[a]!.rank - tags[b]!.rank || a - b)
  const placed: Rect[] = [...taken]
  for (const i of order) {
    const tag = tags[i]!
    for (let level = tag.want; level > 0; level--) {
      const box = tagRect(tag, level as TagLevel)
      const gap = level <= tag.held ? room.keep : room.grow
      const inside = box && box.left >= view.left + gap && box.right <= view.right - gap && box.top >= view.top && box.bottom <= view.bottom
      if (!inside || placed.some((p) => near(box, p, gap))) continue
      levels[i] = level as TagLevel
      placed.push(box)
      break
    }
  }
  return levels
}
