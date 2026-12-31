/** Cost simulator: three levers, two bars that move with them. Sample model, see costModel.ts. */

import { useState, type CSSProperties } from "react";
import { COST, COST_START, costAfter } from "./costModel";

const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

export function CostSim(_props: Record<string, unknown> = {}) {
  const [levers, setLevers] = useState(COST_START);
  const { after, pct } = costAfter(levers);

  return (
    <article className="mx-card cost" data-domain="devops">
      <h3>Pull the levers on a cloud bill</h3>
      <div className="cost-stage">
        <div className="cost-bars" aria-hidden="true">
          <span className="cost-bar cost-bar--before" style={{ "--h": 1 } as CSSProperties}>
            <i>{dollars(COST.base)}</i>
          </span>
          <span className="cost-bar" style={{ "--h": after / COST.base } as CSSProperties}>
            <i>{dollars(after)}</i>
          </span>
        </div>
        <output className="cost-cut" aria-live="polite">
          −{pct}%<small>{dollars(COST.base - after)} saved a month</small>
        </output>
      </div>
      <div className="cost-levers">
        {COST.levers.map((lever) => (
        <label key={lever.id} className="cost-lever">
          <span>{lever.label}</span>
          <input
            type="range"
            min={0}
            max={100}
            value={levers[lever.id]}
            onChange={(e) => setLevers({ ...levers, [lever.id]: Number(e.target.value) })}
          />
        </label>
      ))}
      </div>
      <p className="cost-note">Sample numbers, not the live bill.</p>
    </article>
  );
}
