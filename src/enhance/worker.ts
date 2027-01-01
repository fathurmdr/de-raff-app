import type { Raster } from '../imaging/types'
import { models, type Job } from './active'
import { fetchFiles } from './files'
import type { Enhance } from './model'

/** What the service is busy with. `fraction` is the share of that stage that is done, 0..1. */
export interface Progress {
  stage: 'download' | 'start' | 'clean'
  fraction: number
}

/** A worker does one kind of job, so only one model is in memory. */
export interface Request {
  job: Job
  gpu: boolean
  page: Blob
}

export type Message = { type: 'progress'; progress: Progress } | { type: 'done'; blob: Blob } | { type: 'error'; message: string }

const report = (stage: Progress['stage'], fraction: number) =>
  send({ type: 'progress', progress: { stage, fraction } })
const send = (message: Message) => self.postMessage(message)

let ready: Promise<Enhance> | null = null

self.onmessage = async ({ data: { job, gpu, page } }: MessageEvent<Request>) => {
  try {
    const model = models[job](gpu)
    ready ??= fetchFiles(model.files, (fraction) => report('download', fraction), model.cache).then((files) => {
      report('start', 0)
      return model.load(files)
    })
    const enhance = await ready
    report('clean', 0)
    const bitmap = await createImageBitmap(page)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    const result = await enhance(ctx.getImageData(0, 0, canvas.width, canvas.height) as Raster, (fraction) =>
      report('clean', fraction),
    )
    ctx.putImageData(new ImageData(result.data, result.width, result.height), 0, 0)
    // The smoothed page still goes through a filter, which would bring out JPEG noise.
    const quality = job === 'smooth' ? 0.93 : 0.85
    send({ type: 'done', blob: await canvas.convertToBlob({ type: 'image/jpeg', quality }) })
  } catch (error) {
    ready = null
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
