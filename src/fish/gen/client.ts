/**
 * Asks for generated assets: `await assetFactory.get("prop", { id, tier })`.
 * A small worker pool does the work; results are kept, so going back to an
 * environment costs nothing. Waiting jobs go by `JOB_RANK`, then by age.
 * Without workers it builds inline, one job per macrotask.
 */
import { JOB_RANK, runJob, type JobArgs, type JobKind, type JobResult } from "./jobs"
import type { WorkerReply, WorkerRequest } from "./worker"

const MAX_WORKERS = 4

interface Pending {
  request: WorkerRequest
  resolve: (r: never) => void
  reject: (e: Error) => void
}

export interface AssetFactory {
  get<K extends JobKind>(kind: K, args: JobArgs<K>): Promise<JobResult<K>>
}

function spawn(): Worker | null {
  if (typeof Worker === "undefined") return null
  try {
    return new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })
  } catch {
    return null
  }
}

export function createAssetFactory(makeWorker: () => Worker | null = spawn): AssetFactory {
  const results = new Map<string, Promise<unknown>>()
  const queue: Pending[] = []
  const running = new Map<number, Pending>()
  const idle: Worker[] = []
  let spawned = 0
  let inline = false
  let nextKey = 1
  const limit = Math.max(1, Math.min(MAX_WORKERS, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1))

  function settle(key: number, reply: WorkerReply): void {
    const job = running.get(key)
    running.delete(key)
    if (!job) return
    if ("error" in reply) job.reject(new Error(reply.error))
    else job.resolve(reply.result as never)
  }
  function runInline(job: Pending): void {
    setTimeout(() => {
      const { key, kind, args } = job.request
      running.set(key, job)
      try {
        settle(key, { key, result: runJob(kind, args as never).result })
      } catch (e) {
        settle(key, { key, error: e instanceof Error ? e.message : String(e) })
      }
    }, 0)
  }
  function takeWorker(): Worker | null {
    const ready = idle.pop()
    if (ready) return ready
    if (spawned >= limit) return null
    const w = makeWorker()
    if (!w) {
      inline = spawned === 0
      return null
    }
    spawned++
    return w
  }
  function pump(): void {
    while (queue.length) {
      const w = inline ? null : takeWorker()
      if (inline) {
        for (const job of queue.splice(0)) runInline(job)
        return
      }
      if (!w) return
      const job = queue.shift()!
      running.set(job.request.key, job)
      w.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        settle(data.key, data)
        idle.push(w)
        pump()
      }
      // A worker that cannot start (blocked by policy, chunk gone): build here instead.
      w.onerror = (e) => {
        e.preventDefault()
        w.terminate()
        spawned--
        running.delete(job.request.key)
        inline = true
        queue.unshift(job)
        pump()
      }
      w.postMessage(job.request)
    }
  }

  return {
    get(kind, args) {
      const id = `${kind}:${JSON.stringify(args)}`
      const known = results.get(id)
      if (known) return known as Promise<JobResult<typeof kind>>
      const made = new Promise<never>((resolve, reject) => {
        const job: Pending = { request: { key: nextKey++, kind, args }, resolve, reject }
        const behind = queue.findIndex((q) => JOB_RANK[q.request.kind] > JOB_RANK[kind])
        queue.splice(behind < 0 ? queue.length : behind, 0, job)
      })
      results.set(id, made)
      // A failed build may be asked for again.
      made.catch(() => results.delete(id))
      pump()
      return made
    },
  }
}

export const assetFactory = createAssetFactory()
