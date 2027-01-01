import { bestStep, type Fitted } from './fit'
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

/** From hardly touched to barely readable. */
const STEPS: Squeeze[] = [
  { maxSide: 3000, quality: 0.85 },
  { maxSide: 2600, quality: 0.8 },
  { maxSide: 2400, quality: 0.75 },
  { maxSide: 2200, quality: 0.72 },
  { maxSide: 2000, quality: 0.7 },
  { maxSide: 1900, quality: 0.65 },
  { maxSide: 1800, quality: 0.6 },
  { maxSide: 1700, quality: 0.57 },
  { maxSide: 1600, quality: 0.54 },
  { maxSide: 1500, quality: 0.52 },
  { maxSide: 1400, quality: 0.5 },
  { maxSide: 1300, quality: 0.46 },
  { maxSide: 1200, quality: 0.42 },
  { maxSide: 1100, quality: 0.38 },
  { maxSide: 1000, quality: 0.35 },
]

/** The best quality under `limit` bytes. Text stays text. */
export async function compressTo(file: Blob, limit: number, onTry?: (count: number) => void): Promise<Fitted<Blob>> {
  const plain = await compress(file, 'ringan')
  if (plain.size <= limit) return { made: plain, fits: true }
  let count = 0
  const { made, fits } = await bestStep(
    STEPS,
    (squeeze) => {
      onTry?.(++count)
      return work({ type: 'compress', file, squeeze })
    },
    limit,
  )
  return { made: made.size < plain.size ? made : plain, fits }
}
