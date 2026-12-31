/**
 * LayoutRenderer — schema-driven block tree + Open Design matrix chrome.
 *
 * When `meta.dag.levels` is present:
 *   - one titled band per level, always at full contrast
 *   - bands a host page folds or already tells itself (`presentation`)
 * Otherwise: simple stagger (+ optional 12-col span grid).
 */

import {
  useEffect,
  useMemo,
  useRef,
  type ComponentType,
  type CSSProperties,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import type { Layout } from "@/content/schema";
import { REGISTRY } from "./registry";
import type { Block, BlockType } from "./registry";
import { BlockErrorBoundary } from "./BlockErrorBoundary";
import {
  useLayoutTheme,
  type LayoutThemeMode,
} from "@/hooks/useLayoutTheme";
import { AgenticHeader } from "@/components/AgenticHeader";
import { SourceCitations } from "@/components/SourceCitations";
import { cn } from "@/lib/utils";
import { LayoutRenderContext } from "./layoutContext";
import {
  normalizeDagLevels,
  splitFolded,
  unfoldAround,
  visibleBlocks,
  type Presentation,
} from "./dagLevels";
import "@/styles/matrix.css";

function renderBlock(
  block: Block,
  i: number,
  reduced: boolean | null,
  opts?: {
    style?: CSSProperties;
    matrix?: boolean;
  },
) {
  const Comp = REGISTRY[block.type as BlockType] as
    | ComponentType<Block["props"]>
    | undefined;
  if (!Comp) {
    if (import.meta.env.DEV) {
      console.warn(
        `[LayoutRenderer] Unknown block type "${block.type}" (id=${block.id}) — skipped`,
      );
    }
    return null;
  }

  const shell = (
    <BlockErrorBoundary blockId={block.id}>
      <Comp {...block.props} />
    </BlockErrorBoundary>
  );

  if (opts?.matrix) {
    return (
      <section
        key={block.id}
        id={`block-${block.id}`}
        data-block-id={block.id}
        data-dag-id={block.id}
        style={opts.style}
        className="min-w-0 h-full"
      >
        {shell}
      </section>
    );
  }

  return (
    <motion.section
      key={block.id}
      id={`block-${block.id}`}
      data-block-id={block.id}
      style={opts?.style}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay: i * 0.04, ease: [0.16, 1, 0.3, 1] }}
      className="min-w-0"
    >
      {shell}
    </motion.section>
  );
}

function MatrixLevels({
  layout,
  reduced,
  presentation,
}: {
  layout: Layout;
  reduced: boolean | null;
  presentation?: Presentation;
}) {
  const levels = useMemo(() => normalizeDagLevels(layout), [layout]);
  const { open, folded } = useMemo(
    () => splitFolded(layout, presentation),
    [layout, presentation],
  );
  const byId = useMemo(() => new Map(open.map((b) => [b.id, b])), [open]);
  const used = new Set<string>();
  let anim = 0;
  const bands = levels
    .map((lvl) => ({
      ...lvl,
      blocks: lvl.nodes
        .map((id) => byId.get(id))
        .filter((b): b is Block => Boolean(b)),
    }))
    .filter((lvl) => lvl.blocks.length > 0);
  for (const band of bands) for (const b of band.blocks) used.add(b.id);
  const rest = [...byId.values()].filter((b) => !used.has(b.id));

  return (
    <div className="matrix-home">
      <div className="matrix-page dag-levels" id="bento">
        {bands.map((band) => {
          // Explicit level.cols wins (e.g. deep-dive cols:1); else pack peers.
          const cols = Math.min(4, Math.max(1, band.cols ?? band.blocks.length));
          const nodes = (
            <div className={cn("dag-level-nodes", `cols-${cols}`)}>
              {band.blocks.map((block) =>
                renderBlock(block, anim++, reduced, { matrix: true }),
              )}
            </div>
          );
          return (
            <section
              key={`lvl-${band.level}-${band.label}`}
              className="dag-level"
              id={`level-${band.level}`}
              data-dag-level={band.level}
            >
              <h3 className="dag-level-title">{band.label}</h3>
              {nodes}
            </section>
          );
        })}
        {rest.map((block) => (
          <section key={`orphan-${block.id}`} className="dag-level" data-dag-level="rest">
            <div className="dag-level-nodes cols-1">
              {renderBlock(block, anim++, reduced, { matrix: true })}
            </div>
          </section>
        ))}
        {folded.length ? (
          <details className="dag-fold">
            <summary>{presentation?.foldTitle ?? "More"}</summary>
            <div className="dag-level-nodes cols-1">
              {folded.map((block) => renderBlock(block, anim++, reduced, { matrix: true }))}
            </div>
          </details>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Show the visitor *what* changed after an ask patch.
 *
 * `meta.patchedBlockIds` has been stamped by the backend for a while and read
 * by nobody — without it a surgical patch is indistinguishable from a page
 * flash. Scrolls the first patched block into view and pulses each one.
 */
function usePatchHighlight(
  patchedIds: string[] | undefined,
  reduced: boolean | null,
) {
  const seen = useRef<string>("");
  useEffect(() => {
    const ids = patchedIds ?? [];
    const key = ids.join(",");
    // Re-render with the same patch set must not re-pulse.
    if (!ids.length || key === seen.current) return;
    seen.current = key;

    const nodes = ids
      .map((id) => document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`))
      .filter((n): n is HTMLElement => Boolean(n));
    if (!nodes.length) return;

    unfoldAround(nodes[0]);
    nodes[0].scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "center",
    });
    // Move keyboard focus too, not just the scroll — otherwise a keyboard
    // user is left in the chat input and has to tab through unrelated
    // content to reach what just changed. Only add tabindex if the element
    // isn't already focusable, and remove it again once the pulse ends so
    // the block doesn't linger in the tab order or confuse screen readers.
    const hadTabIndex = nodes[0].hasAttribute("tabindex");
    if (!hadTabIndex) nodes[0].setAttribute("tabindex", "-1");
    nodes[0].focus({ preventScroll: true });

    const unmark = () => {
      for (const node of nodes) {
        if (document.body.contains(node)) node.classList.remove("is-patched");
      }
      if (!hadTabIndex && document.body.contains(nodes[0])) {
        nodes[0].removeAttribute("tabindex");
      }
    };
    for (const node of nodes) node.classList.add("is-patched");
    const timer = window.setTimeout(unmark, 2200);
    // Unmark on cleanup too — an unmount/re-render before the timer fires
    // must not leave the class stuck on a node that outlives this effect.
    return () => {
      window.clearTimeout(timer);
      unmark();
    };
  }, [patchedIds, reduced]);
}

/**
 * Renders a `Layout`'s blocks through the registry — DAG-banded matrix rows
 * when `meta.dag` is present, else a stagger/span grid, applying the
 * layout's theme and pulse-highlighting any patched blocks on change.
 */
export function LayoutRenderer({
  layout,
  themeMode = "auto",
  presentation,
}: {
  layout: Layout;
  themeMode?: LayoutThemeMode;
  /** What the host page already shows (hide) or wants folded. */
  presentation?: Presentation;
}) {
  const reduced = useReducedMotion();
  useLayoutTheme(layout, { mode: themeMode });

  usePatchHighlight(layout.meta.patchedBlockIds, reduced);

  const hasDag = Boolean(layout.meta.dag?.levels?.length);

  const usesGrid =
    !hasDag &&
    layout.blocks.some(
      (b) => b.layout && (b.layout.span != null || b.layout.order != null),
    );

  return (
    <LayoutRenderContext.Provider value={layout}>
    <div
      className={cn(
        "w-full",
        hasDag && "layout-canvas layout-canvas--matrix",
        usesGrid && "layout-canvas layout-canvas--grid",
        !hasDag && !usesGrid && "layout-canvas layout-canvas--stack space-y-6",
      )}
      data-layout-canvas={hasDag ? "matrix" : usesGrid ? "grid" : "stack"}
    >
      {presentation?.quiet ? null : <AgenticHeader meta={layout.meta} />}
      {hasDag ? (
        <MatrixLevels layout={layout} reduced={reduced} presentation={presentation} />
      ) : (
        <div
          className={cn(
            usesGrid && "grid grid-cols-12 gap-4 auto-rows-min",
            !usesGrid && "flex flex-col gap-6",
          )}
        >
          {visibleBlocks(layout, presentation).map((block, i) => {
            const span = block.layout?.span;
            const order = block.layout?.order;
            const style: CSSProperties = {};
            if (usesGrid) {
              style.gridColumn = span
                ? `span ${Math.min(12, Math.max(1, span))} / span ${Math.min(12, Math.max(1, span))}`
                : "span 12 / span 12";
              if (order != null) style.order = order;
            }
            return renderBlock(block, i, reduced, { style });
          })}
        </div>
      )}
      <SourceCitations sources={layout.meta.sources} />
    </div>
    </LayoutRenderContext.Provider>
  );
}
