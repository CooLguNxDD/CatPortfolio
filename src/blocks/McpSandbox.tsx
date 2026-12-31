/**
 * Mock Whiskers Agent MCP tool sandbox — client-only demo (no PHI, no live backend).
 * Ported from OD cat-portfolio-system prototypes/matrix-home.html.
 */

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { usePlay } from "@/visuals/usePlay";

const TOOL_DEMOS: Record<
  string,
  {
    label: string;
    args: Record<string, unknown>;
    latencyMs: number;
    confidence: number;
    route: string[];
    result: Record<string, unknown>;
  }
> = {
  classify_patient_response: {
    label: "Read a patient reply",
    args: { text: "feeling worse today, cough", lang: "en" },
    latencyMs: 42,
    confidence: 0.91,
    route: ["classify_patient_response", "get_patient_alerts"],
    result: { label: "NOT_OK", urgency: "elevated", reason: "symptom_worsening" },
  },
  query_clinical_dictionary: {
    label: "Look up a term",
    args: { term: "SpO2" },
    latencyMs: 28,
    confidence: 0.96,
    route: ["query_clinical_dictionary"],
    result: {
      term: "SpO2",
      definition: "Peripheral capillary oxygen saturation",
    },
  },
  list_not_ok_patients: {
    label: "Find who needs help",
    args: { clinic_id: "demo", window_days: 7 },
    latencyMs: 67,
    confidence: 0.88,
    route: ["list_not_ok_patients", "search_patients"],
    result: { count: 3, note: "demo ids only — no PHI" },
  },
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

type LogKind = "dim" | "prompt" | "cmd" | "lat" | "ok" | "json";
type LogSegment = { kind: LogKind; text: string };
type LogLine = {
  segments: LogSegment[];
  /** Trailing blinking cursor rendered inline after this line's segments. */
  cursor?: boolean;
};

const seg = (kind: LogKind, text: string): LogSegment => ({ kind, text });

const READY_LINES: LogLine[] = [
  { segments: [seg("dim", "// ready")] },
  {
    segments: [seg("prompt", "mcp>"), seg("dim", "pick a tool above")],
    cursor: true,
  },
];

/** Interactive MCP mock terminal for matrix L3. */
export function McpSandbox(_props: Record<string, unknown> = {}) {
  const [lines, setLines] = useState<LogLine[]>(READY_LINES);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const mountedRef = useRef(true);
  const [ref, play] = usePlay<HTMLElement>();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The first tool runs by itself when the card comes into view, so there is something to see.
  useEffect(() => {
    if (play === "live" && !active) void runTool(Object.keys(TOOL_DEMOS)[0]);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [play]);

  const runTool = async (name: string) => {
    const demo = TOOL_DEMOS[name];
    if (!demo || busy) return;
    setBusy(true);
    setActive(name);
    try {
      setLines([
        { segments: [seg("dim", "// pick the tool by meaning")] },
        { segments: [seg("prompt", "mcp>"), seg("cmd", `tools/call ${name}`)] },
        { segments: [seg("dim", `args ${JSON.stringify(demo.args)}`)] },
      ]);
      await sleep(280);
      if (!mountedRef.current) return;
      setLines((prev) => [
        ...prev,
        {
          segments: [
            seg(
              "lat",
              `${demo.route.join(" then ")}, ${Math.round(demo.confidence * 100)}% sure`,
            ),
          ],
        },
      ]);
      await sleep(220);
      if (!mountedRef.current) return;
      setLines((prev) => [
        ...prev,
        { segments: [seg("ok", `✓ ${demo.latencyMs} ms`)] },
      ]);
      await sleep(180);
      if (!mountedRef.current) return;
      setLines((prev) => [
        ...prev,
        { segments: [seg("json", JSON.stringify(demo.result, null, 2))] },
        { segments: [seg("prompt", "mcp>")], cursor: true },
      ]);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <article ref={ref} className="mx-card sandbox-card" data-domain="ai">
      <h3>Call a clinical tool</h3>
      <div className="sandbox mt-4">
        <div className="sandbox-toolbar">
          {Object.entries(TOOL_DEMOS).map(([name, demo]) => (
            <button
              key={name}
              type="button"
              disabled={busy}
              data-tool={name}
              aria-pressed={active === name}
              onClick={() => {
                setAsked(true);
                void runTool(name);
              }}
              className="sandbox-tool"
            >
              {demo.label}
            </button>
          ))}
        </div>
        {/* Announced only once the visitor asked for a run, not for the first automatic one. */}
        <div className="sandbox-term" aria-live={asked ? "polite" : "off"}>
          {lines.map((l, i) => (
            <div key={i}>
              {l.segments.map((s, si) => (
                <span key={si} className={cn(s.kind, si > 0 && "ml-1")}>
                  {s.text}
                </span>
              ))}
              {l.cursor ? <span className="sandbox-cursor" /> : null}
            </div>
          ))}
        </div>
        <p className="cost-note">Simulated in your browser, no patient data.</p>
      </div>
    </article>
  );
}
