import type { CSSProperties } from "react";
import type { PropsOf } from "@/render/registry";
import { Flow, slot } from "@/visuals/parts";
import { usePlay } from "@/visuals/usePlay";
import { FLOW_BOX, flowPills } from "./flowLayout";
import "@/visuals/visuals.css";

/** Flow graph with a packet on every edge; a still drawing under reduced motion. */
export function FlowAnim(props: PropsOf<"flowAnim">) {
  const [ref, play] = usePlay<SVGSVGElement>();
  const pills = flowPills(props.nodes ?? []);
  const at = new Map(pills.map((p) => [p.id, p]));
  const edges = (props.edges ?? []).flatMap((e) => {
    const a = at.get(e.from);
    const b = at.get(e.to);
    return a && b ? [{ ...e, a, b }] : [];
  });
  const label = [props.title, ...edges.map((e) => `${e.a.lines.join(" ")} to ${e.b.lines.join(" ")}`)]
    .filter(Boolean)
    .join(". ");

  return (
    <section className="h-full rounded-[var(--radius-lg)] bg-(--card) p-[var(--pad-card)]">
      {props.title ? <h3 className="mb-4 font-semibold text-(--fg)">{props.title}</h3> : null}
      <svg
        ref={ref}
        viewBox={`0 0 ${FLOW_BOX.w} ${FLOW_BOX.h}`}
        className="scene mx-auto max-w-xl"
        role="img"
        aria-label={label}
        data-play={props.animate === false ? "still" : play}
        style={{ "--scene-accent": "var(--accent-ai, var(--amber))" } as CSSProperties}
      >
        {edges.map((e, i) => (
          <Flow key={`${e.from}-${e.to}-${i}`} d={`M${e.a.x} ${e.a.y} L${e.b.x} ${e.b.y}`} i={i} />
        ))}
        {edges.map((e, i) =>
          e.label ? (
            <text
              key={`${e.from}-${e.to}-${i}`}
              className="sc-tiny sc-word--halo sc-pop"
              style={slot(edges.length + i)}
              x={(e.a.x + e.b.x) / 2}
              y={(e.a.y + e.b.y) / 2 + 4}
              textAnchor="middle"
            >
              {e.label}
            </text>
          ) : null,
        )}
        {pills.map((p, i) => (
          <g key={p.id} className="sc-pop" style={slot(i)}>
            <rect className="sc-box sc-box--on" x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} rx={FLOW_BOX.lineHeight / 2} />
            {p.lines.map((line, n) => (
              <text
                key={line}
                className="sc-word"
                x={p.x}
                y={p.y + 5.5 + (n - (p.lines.length - 1) / 2) * FLOW_BOX.line}
                textAnchor="middle"
              >
                {line}
              </text>
            ))}
          </g>
        ))}
      </svg>
    </section>
  );
}
