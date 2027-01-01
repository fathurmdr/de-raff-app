import workerUrl from 'tesseract.js/dist/worker.min.js?url'

/**
 * Talks to the worker of Tesseract.js directly. Its own `createWorker` can't be used: it
 * mixes up names and contents when it is handed two languages from memory, and then hangs
 * instead of reporting an error. These messages are internal to Tesseract.js, which is why
 * package.json pins its exact version.
 */
export class OcrEngine {
  #worker = new Worker(workerUrl)
  #job: { resolve: (data: never) => void; reject: (e: Error) => void } | null = null
  #onProgress: (done: number) => void = () => {}

  constructor() {
    this.#worker.onmessage = ({ data: message }) => {
      if (message.status === 'progress') {
        if (message.data.status === 'recognizing text') this.#onProgress(message.data.progress)
      } else if (message.status === 'resolve') this.#job?.resolve(message.data as never)
      else this.#job?.reject(new Error(String(message.data)))
    }
    this.#worker.onerror = (event) => this.#job?.reject(new Error(event.message || 'Worker berhenti'))
  }

  #call<T>(action: string, payload: object): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.#job = { resolve, reject }
      this.#worker.postMessage({ workerId: 'ocr', jobId: action, action, payload })
    })
  }

  async start(coreUrl: string, languages: { code: string; data: Uint8Array }[]) {
    await this.#call('load', { options: { lstmOnly: true, corePath: coreUrl, logging: false } })
    await this.#call('loadLanguage', { langs: languages, options: { cacheMethod: 'none', gzip: true, lstmOnly: true } })
    // 1 is the LSTM engine, the only one in our core file.
    await this.#call('initialize', { langs: languages.map((l) => l.code).join('+'), oem: 1 })
  }

  async read(image: Blob, onProgress: (done: number) => void): Promise<string> {
    this.#onProgress = onProgress
    const bytes = new Uint8Array(await image.arrayBuffer())
    const { text } = await this.#call<{ text: string }>('recognize', { image: bytes, options: {}, output: { text: true } })
    return text.trim()
  }

  /** Stops right away, also in the middle of a page, and frees the memory. */
  close() {
    this.#worker.terminate()
    this.#job?.reject(new Error('Dihentikan'))
  }
}
