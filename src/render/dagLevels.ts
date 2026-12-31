/** Pure helpers for `meta.dag` level bands and what a page shows, folds or skips. */

import type { Layout } from "@/content/schema"

export type DagLevelView = {
  level: number
  label: string
  nodes: string[]
  /** Peer columns in this band; omit = auto from node count. */
  cols?: number
}

/** Normalize `layout.meta.dag` into display levels. */
export function normalizeDagLevels(layout: Layout | null | undefined): DagLevelView[] {
  return (layout?.meta?.dag?.levels ?? []).map((l) => ({
    level: l.level,
    label: l.label || `Level ${l.level}`,
    nodes: [...(l.nodes ?? [])],
    cols: typeof l.cols === "number" && l.cols >= 1 && l.cols <= 4 ? l.cols : undefined,
  }))
}

/** How a host page wants the layout drawn next to its own content. */
export interface Presentation {
  /** Block types the page already tells in its own way. */
  hide?: readonly string[]
  /** Block types that start folded under a disclosure. */
  fold?: readonly string[]
  /** Label of that disclosure. */
  foldTitle?: string
  /** Skip the curation banner; the host page has said it. */
  quiet?: boolean
}

type Block = Layout["blocks"][number]

/** Blocks the page still has to draw. A block chat just patched is never hidden. */
export function visibleBlocks(layout: Layout, presentation: Presentation = {}): Block[] {
  const hide = new Set(presentation.hide ?? [])
  const patched = new Set(layout.meta.patchedBlockIds ?? [])
  return layout.blocks.filter((b) => !hide.has(b.type) || patched.has(b.id))
}

/** Split what is drawn openly from what waits under the disclosure. Chat's own patch always shows. */
export function splitFolded(layout: Layout, presentation: Presentation = {}): { open: Block[]; folded: Block[] } {
  const fold = new Set(presentation.fold ?? [])
  const patched = new Set(layout.meta.patchedBlockIds ?? [])
  const blocks = visibleBlocks(layout, presentation)
  const waits = (b: Block) => fold.has(b.type) && !patched.has(b.id)
  return { open: blocks.filter((b) => !waits(b)), folded: blocks.filter(waits) }
}

/** Open any disclosure around an element so it can be scrolled to. */
export function unfoldAround(el: Element): void {
  const details = el.closest("details")
  if (details) details.open = true
}
