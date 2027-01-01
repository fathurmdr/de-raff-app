import type { Squeeze } from './images'
import { lockArgs, pageArgs, unlockArgs, WrongPassword, type PageRef } from './qpdf'
import type { Answer, Job } from './worker'

/** A fresh worker per job: ending it is the only way to give its memory back to the phone. */
function work(job: Job): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      worker.terminate()
      if ('ok' in data) resolve(new Blob([data.ok], { type: 'application/pdf' }))
      else reject(data.wrongPassword ? new WrongPassword(data.error) : new Error(data.error))
    }
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message || 'Worker berhenti'))
    }
    worker.postMessage(job)
  })
}

export const arrange = (files: Blob[], pages: PageRef[]) => work({ type: 'qpdf', files, args: pageArgs(pages) })
export const lock = (file: Blob, password: string) => work({ type: 'qpdf', files: [file], args: lockArgs(password) })
export const unlock = (file: Blob, password: string) => work({ type: 'qpdf', files: [file], args: unlockArgs(password) })

export type Level = 'ringan' | 'seimbang' | 'kecil'

const LEVELS: Record<Level, Squeeze | undefined> = {
  ringan: undefined,
  seimbang: { maxSide: 2000, quality: 0.7 },
  kecil: { maxSide: 1400, quality: 0.5 },
}

/** Never returns something larger than it was given. */
export async function compress(file: Blob, level: Level): Promise<Blob> {
  const small = await work({ type: 'compress', file, squeeze: LEVELS[level] })
  return small.size < file.size ? small : file
}
