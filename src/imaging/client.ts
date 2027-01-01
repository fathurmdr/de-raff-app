import type { Rendered, RenderOptions, Request } from './worker'
import type { Quad, Raster } from './types'

let worker: Worker | null = null
let nextId = 0
const waiting = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>()

function start(): Worker {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (event: MessageEvent<{ id: number; result?: never; error?: string }>) => {
    const { id, result, error } = event.data
    const job = waiting.get(id)
    waiting.delete(id)
    if (error !== undefined) job?.reject(new Error(error))
    else job?.resolve(result as never)
  }
  w.onerror = (event) => {
    // The worker is gone (most likely out of memory). Fail its jobs and start fresh next time.
    for (const job of waiting.values()) job.reject(new Error(event.message || 'Worker berhenti'))
    waiting.clear()
    w.terminate()
    worker = null
  }
  return w
}

function call<T>(req: Request, transfer: Transferable[] = []): Promise<T> {
  worker ??= start()
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: never) => void, reject })
    worker!.postMessage({ id, req }, transfer)
  })
}

/** Corners are fractions of the image size (0..1), so they hold at any resolution. */
export const detectFrame = (frame: Raster) =>
  call<Quad | null>({ type: 'detectFrame', frame }, [frame.data.buffer])

export const detectPhoto = (key: string, photo: Blob) =>
  call<Quad | null>({ type: 'detectPhoto', key, photo })

export const render = (options: RenderOptions) => call<Rendered>({ type: 'render', options })
