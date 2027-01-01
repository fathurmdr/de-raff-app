/** Reads QR codes on the device, in a worker. */
export class QrReader {
  #worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  #nextId = 0
  #waiting = new Map<number, { resolve: (text: string | null) => void; reject: (e: Error) => void }>()

  constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<{ id: number; text: string | null; error?: string }>) => {
      const job = this.#waiting.get(data.id)
      this.#waiting.delete(data.id)
      if (data.error !== undefined) job?.reject(new Error(data.error))
      else job?.resolve(data.text)
    }
    this.#worker.onerror = (event) => {
      for (const job of this.#waiting.values()) job.reject(new Error(event.message || 'Worker berhenti'))
      this.#waiting.clear()
    }
  }

  /** The text in the code, or null when there is none in the picture. */
  read(image: ImageData | Blob): Promise<string | null> {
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
