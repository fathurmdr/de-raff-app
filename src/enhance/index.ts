import { models, type Job } from './active'
import { hasFiles } from './files'
import type { Message, Progress, Request } from './worker'

export type { Job, Progress }

/**
 * AI enhancement as a service for the rest of the app: a page image goes in, a cleaned
 * page image comes out. Runs on the device, in its own worker. Which model does the work
 * is decided in ./active.ts.
 */

let gpu: Promise<boolean> | null = null
/** True when the browser can run models on a real graphics chip. */
const hasGpu = () =>
  (gpu ??= (async () => {
    const adapter = await navigator.gpu?.requestAdapter()
    return !!adapter && !adapter.info?.isFallbackAdapter
  })().catch(() => false))

/** What the first use of a job still has to download. Nothing when it works offline already. */
export async function checkModel(job: Job): Promise<{ downloaded: boolean; bytes: number; gpu: boolean }> {
  const gpu = await hasGpu()
  const model = models[job](gpu)
  return {
    gpu,
    downloaded: await hasFiles(model.files, model.cache).catch(() => false),
    bytes: model.files.reduce((sum, f) => sum + f.bytes, 0),
  }
}

let worker: { job: Job; thread: Worker } | null = null
let current: { reject: (e: Error) => void } | null = null

export class Cancelled extends Error {}

/** Cleans one page. The model is downloaded on first use. Stops whatever was still running. */
export async function enhance(job: Job, page: Blob, onProgress?: (progress: Progress) => void): Promise<Blob> {
  cancelEnhance()
  return new Promise<Blob>((resolve, reject) => {
    const mine = { reject }
    current = mine
    void hasGpu().then((gpu) => {
      if (current !== mine) return
      // One model at a time: together they are too much for the memory of a phone.
      if (worker?.job !== job) release()
      worker ??= { job, thread: new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) }
      const { thread } = worker
      thread.onmessage = ({ data }: MessageEvent<Message>) => {
        if (data.type === 'progress') return onProgress?.(data.progress)
        current = null
        if (data.type === 'done') resolve(data.blob)
        else {
          release()
          reject(new Error(data.message))
        }
      }
      thread.onerror = (event) => {
        current = null
        release()
        reject(new Error(event.message || 'Worker berhenti'))
      }
      thread.postMessage({ job, gpu, page } satisfies Request)
    })
  })
}

/** Stops the page being cleaned, if any. */
export function cancelEnhance() {
  if (!current) return
  const { reject } = current
  current = null
  release()
  reject(new Cancelled())
}

/** Frees the memory of the model, which is a lot on a phone. */
export function release() {
  worker?.thread.terminate()
  worker = null
}
