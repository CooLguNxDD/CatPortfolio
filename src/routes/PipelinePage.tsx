import { Component, lazy, Suspense, useState, type ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft, Check, Undo2, UserCheck } from "lucide-react"
import { fetchAgentStatus } from "@/api/agentStatus"
import snapshot from "@/content/pipeline.json"
import { PipelineSchema } from "@/content/pipelineSchema"
import type { DomainIdType } from "@/content/schema"
import { stopIcon } from "@/pipeline/icons"
import { PackPicture, RoutePicture } from "@/pipeline/pictures"
import type { PipelineStop } from "@/pipeline/timeline"
import { FishShape } from "@/visuals/parts"
import "@/styles/pipeline.css"

const content = PipelineSchema.parse(snapshot)

/** Progressive enhancement in its own chunk: both acts stay readable without it (reduced motion, JS errors, chunk failure). */
const PipelineMotion = lazy(() => import("@/pipeline/PipelineMotion"))

/** A failed motion chunk renders nothing; the text page stays intact. */
class MotionBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error) {
    console.warn("[PipelinePage] motion enhancement failed:", error)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

function PipelineStatus() {
  const { data, isError, isFetching, isPending } = useQuery({
    queryKey: ["pipeline", "agent-status"],
    queryFn: () => fetchAgentStatus({ timeoutMs: 2500 }),
    retry: false,
    refetchInterval: 8000,
  })
  const reachable = !!data && !isError
  // First probe still in flight: neither verdict is known yet. Later refetches keep the last verdict.
  const label = isPending ? "checking backend" : reachable ? "backend reachable" : "offline (snapshot)"
  return (
    <span data-testid="pipeline-status" role="status" aria-busy={isFetching} className="pipeline-status">
      <span aria-hidden="true" className={reachable ? "pipeline-dot is-reachable" : "pipeline-dot"} />
      {label}
    </span>
  )
}

const MODEL_LABEL = { yes: "AI", partly: "Part AI", no: null } as const

interface Step {
  id: string
  name: string
  description: string
  llm?: keyof typeof MODEL_LABEL
}

/** One act as icon rows on a line; `at` is the row being shown, null when nothing moves. */
function Steps({ steps, at, back = false }: { steps: Step[]; at: number | null; back?: boolean }) {
  return (
    <ol className="pipeline-steps" role="list" data-back={back}>
      {steps.map((step, i) => {
        const Icon = stopIcon(step.id)
        const model = step.llm && MODEL_LABEL[step.llm]
        return (
          <li
            key={step.id}
            data-stop-id={step.id}
            data-reached={at === null || back || i <= at}
            aria-current={i === at ? "step" : undefined}
          >
            <span className="pipeline-step-icon"><Icon aria-hidden="true" /></span>
            <div>
              <h3>
                {step.name}
                {model ? <span className="pipeline-llm" data-llm={step.llm}>{model}</span> : null}
              </h3>
              <p>{step.description}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** Lazy public walkthrough: two acts, each a list beside a picture. No runner, model calls, canvas or network coordinates. */
export function PipelinePage() {
  const { tailor, serve } = content
  const run = tailor.recordedRun
  // null = nothing moves (reduced motion, no motion chunk): both pictures are finished.
  const [stop, setStop] = useState<PipelineStop | null>(null)
  const tailorAt = stop?.act === "tailor" ? stop.index : null
  const hop = stop?.act === "serve" ? serve.hops.findIndex((h) => h.id === stop.id) : null
  // Before Act 2 the request waits in the browser.
  const route = stop ? { hop: hop ?? 0, leg: stop.leg } : { hop: 0, leg: "back" as const }

  return (
    <article className="pipeline-page" aria-labelledby="pipeline-title">
      <header className="pipeline-intro">
        <h1 id="pipeline-title">{content.title}</h1>
        <p className="pipeline-lede">{content.introduction}</p>
      </header>

      <div data-pipeline-motion-slot>
        <MotionBoundary><Suspense fallback={null}><PipelineMotion content={content} onStop={setStop} /></Suspense></MotionBoundary>
      </div>

      <section id="tailor" data-act="tailor" data-testid="pipeline-act-tailor" aria-labelledby="tailor-title">
        <h2 id="tailor-title">Act 1 — Tailor</h2>
        <p className="pipeline-section-intro">{tailor.introduction}</p>
        <div className="pipeline-act">
          <Steps steps={tailor.stages} at={tailorAt} />
          <div className="pipeline-stage-picture"><PackPicture content={content} step={tailorAt ?? tailor.stages.length} /></div>
        </div>

        <div className="pipeline-run">
          <div className="pipeline-run-words">
            <h3>{run.previewLabel}</h3>
            <p className="pipeline-fit">{run.fit}</p>
            <p><strong>{run.role}</strong><br />{run.company}</p>
            <p>{run.resume}</p>
            <p>{run.cover}</p>
          </div>
          <figure>
            <ul aria-label="Tailored tank specimens">
              {run.specimens.map((fish) => (
                <li key={fish.slug} data-specimen={fish.slug} data-highlighted={fish.highlighted}>
                  <svg viewBox="0 0 112 64" aria-hidden="true"><FishShape species={fish.slug.replace("weltel-", "") as DomainIdType} /></svg>
                  {fish.label}
                  <span className="sr-only">{fish.highlighted ? "(bright)" : "(dimmed)"}</span>
                </li>
              ))}
            </ul>
            <figcaption>{run.previewDescription}</figcaption>
          </figure>
        </div>

        <ul className="pipeline-checks" aria-label="Checks before anything is sent">
          {tailor.qualityGates.map((gate) => <li key={gate}><Check aria-hidden="true" />{gate}</li>)}
          <li data-human="true"><UserCheck aria-hidden="true" />{tailor.humanReview}</li>
        </ul>
      </section>

      <section id="serve" data-act="serve" data-testid="pipeline-act-serve" aria-labelledby="serve-title">
        <div className="pipeline-serve-top">
          <h2 id="serve-title">Act 2 — Serve</h2>
          <PipelineStatus />
        </div>
        <p className="pipeline-section-intro">{serve.introduction}</p>
        <div className="pipeline-act">
          <Steps
            steps={serve.hops.map((h) => ({ ...h, name: h.role }))}
            at={hop}
            back={!stop || stop.leg === "back"}
          />
          <div className="pipeline-stage-picture"><RoutePicture content={content} {...route} /></div>
        </div>
        <p className="pipeline-return"><Undo2 aria-hidden="true" />{serve.response} {serve.fallback}</p>
      </section>
      <Link to="/" search={(prev) => prev} className="pipeline-back"><ArrowLeft aria-hidden="true" />Back to the portfolio</Link>
    </article>
  )
}
