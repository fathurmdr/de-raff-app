import { activeModel } from './active'
import { hasFiles } from './files'
import type { Message, Progress } from './worker'

export type { Progress }

/**
 * AI enhancement as a service for the rest of the app: a page image goes in, a cleaned
 * page image comes out. Runs on the device, in its own worker. Which model does the work
 * is decided in ./active.ts.
 */

export const downloadSize = activeModel.files.reduce((sum, f) => sum + f.bytes, 0)

export const isDownloaded = () => hasFiles(activeModel.files).catch(() => false)

let worker: Worker | null = null
let current: { reject: (e: Error) => void } | null = null

export class Cancelled extends Error {}

/** Cleans one page. The model is downloaded on first use. */
export function enhance(page: Blob, onProgress?: (progress: Progress) => void): Promise<Blob> {
  cancelEnhance()
  worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  const w = worker
  return new Promise<Blob>((resolve, reject) => {
    current = { reject }
    w.onmessage = ({ data }: MessageEvent<Message>) => {
      if (data.type === 'progress') return onProgress?.(data.progress)
      current = null
      if (data.type === 'done') resolve(data.blob)
      else {
        release()
        reject(new Error(data.message))
      }
    }
    w.onerror = (event) => {
      current = null
      release()
      reject(new Error(event.message || 'Worker berhenti'))
    }
    w.postMessage(page)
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
  worker?.terminate()
  worker = null
}
