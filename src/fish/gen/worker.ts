/** Builds assets off the main thread, so generating a reef never drops a frame. */
import { runJob, type JobArgs, type JobKind } from "./jobs"

export interface WorkerRequest {
  key: number
  kind: JobKind
  args: JobArgs<JobKind>
}
export type WorkerReply = { key: number; result: unknown } | { key: number; error: string }

const port = self as unknown as { onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null; postMessage: (m: WorkerReply, t?: Transferable[]) => void }

port.onmessage = ({ data }) => {
  try {
    const { result, buffers } = runJob(data.kind, data.args)
    port.postMessage({ key: data.key, result }, buffers)
  } catch (e) {
    port.postMessage({ key: data.key, error: e instanceof Error ? e.message : String(e) })
  }
}
