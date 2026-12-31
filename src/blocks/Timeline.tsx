import type { CSSProperties } from "react";
import type { PropsOf } from "@/render/registry";
import type { DomainIdType } from "@/content/schema";
import { DOMAIN_LABEL } from "./fishTankTokens";
import { FishShape } from "@/visuals/parts";
import { sceneAccent } from "@/visuals/ProjectScene";
import "@/visuals/visuals.css";
import "./timeline.css";

/** Which animal marks a row: the field named in its tag, else the platform turtle. */
function speciesOf(tag: string | undefined): DomainIdType {
  const words = (tag ?? "").toLowerCase().split(/\W+/);
  const domains = Object.keys(DOMAIN_LABEL) as DomainIdType[];
  return domains.find((d) => words.includes(d)) ?? "platform";
}

/** Career line: one fish per step, swimming along a shared current. */
export function Timeline(props: PropsOf<"timeline">) {
  const items = props.items ?? [];
  return (
    <section className="timeline">
      {props.title ? <h3>{props.title}</h3> : null}
      <ol>
        {items.map((item, i) => {
          const species = speciesOf(item.tag);
          return (
            <li key={`${item.date}-${i}`} style={{ ...sceneAccent(species), "--i": i } as CSSProperties}>
              <svg viewBox="0 0 100 64" aria-hidden="true">
                <FishShape species={species} />
              </svg>
              <p className="timeline-when"><time>{item.date}</time>{item.tag ? <span>{item.tag}</span> : null}</p>
              <strong>{item.title}</strong>
              {item.body ? <p>{item.body}</p> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
