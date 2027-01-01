import { missingBytes } from '../enhance/files'
import { ppocr } from './models/ppocrv6-tiny'
import { OCR_CACHE, type Answer, type Question } from './protocol'

/** How much still has to be downloaded before text can be read. 0 when it is all there. */
export const ocrDownloadSize = () =>
  missingBytes(ppocr.files, OCR_CACHE).catch(() => ppocr.files.reduce((sum, f) => sum + f.bytes, 0))

/**
 * Finds and reads text in pictures, on the device, in a worker. Questions are answered one
 * by one. `onAnswer` gets what is known so far, so lines can show up as they are read.
 */
export class TextReader {
  #worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  #nextId = 0
  #jobs = new Map<number, { onAnswer: (a: Answer) => void; resolve: () => void; reject: (e: Error) => void }>()

  constructor() {
    this.#worker.onmessage = ({ data: { id, ...answer } }: MessageEvent<{ id: number } & Answer>) => {
      const job = this.#jobs.get(id)
      if (answer.type !== 'done' && answer.type !== 'error') return job?.onAnswer(answer as Answer)
      this.#jobs.delete(id)
      if (answer.type === 'done') job?.resolve()
      else job?.reject(new Error(answer.message))
    }
    this.#worker.onerror = (event) => {
      for (const job of this.#jobs.values()) job.reject(new Error(event.message || 'Worker berhenti'))
      this.#jobs.clear()
    }
  }

  ask(question: Question, onAnswer: (answer: Answer) => void = () => {}): Promise<void> {
    const id = this.#nextId++
    return new Promise((resolve, reject) => {
      this.#jobs.set(id, { onAnswer, resolve, reject })
      this.#worker.postMessage({ id, question }, question.type === 'load' ? [] : [question.image.data.buffer])
    })
  }

  /** Stops right away and frees the memory. */
  close() {
    this.#worker.terminate()
  }
}
