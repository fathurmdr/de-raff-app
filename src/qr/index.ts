import type { Code } from './formats'

/** Reads QR codes and barcodes on the device, in a worker. */
export class QrReader {
  #worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  #nextId = 0
  #waiting = new Map<number, { resolve: (code: Code | null) => void; reject: (e: Error) => void }>()

  constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<{ id: number; code: Code | null; error?: string }>) => {
      const job = this.#waiting.get(data.id)
      this.#waiting.delete(data.id)
      if (data.error !== undefined) job?.reject(new Error(data.error))
      else job?.resolve(data.code)
    }
    this.#worker.onerror = (event) => {
      for (const job of this.#waiting.values()) job.reject(new Error(event.message || 'Worker berhenti'))
      this.#waiting.clear()
    }
  }

  /** The code, or null when there is none in the picture. */
  read(image: ImageData | Blob): Promise<Code | null> {
    const id = this.#nextId++
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject })
      this.#worker.postMessage({ id, image }, image instanceof Blob ? [] : [image.data.buffer])
    })
  }

  close() {
    this.#worker.terminate()
  }
}
