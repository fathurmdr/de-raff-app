import type { Raster } from '../imaging/types'
import { activeModel } from './active'
import { keepCardColors } from './colors'
import { fetchFiles } from './files'
import type { Enhance } from './model'

/** What the service is busy with. `fraction` is the share of that stage that is done, 0..1. */
export interface Progress {
  stage: 'download' | 'start' | 'clean'
  fraction: number
}

export type Message = { type: 'progress'; progress: Progress } | { type: 'done'; blob: Blob } | { type: 'error'; message: string }

const report = (stage: Progress['stage'], fraction: number) =>
  send({ type: 'progress', progress: { stage, fraction } })
const send = (message: Message) => self.postMessage(message)

let ready: Promise<Enhance> | null = null

self.onmessage = async (event: MessageEvent<Blob>) => {
  try {
    ready ??= fetchFiles(activeModel.files, (fraction) => report('download', fraction)).then((files) => {
      report('start', 0)
      return activeModel.load(files)
    })
    const enhance = await ready
    report('clean', 0)
    const bitmap = await createImageBitmap(event.data)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    const page = ctx.getImageData(0, 0, canvas.width, canvas.height) as Raster
    const result = keepCardColors(page, await enhance(page, (fraction) => report('clean', fraction)))
    ctx.putImageData(new ImageData(result.data, result.width, result.height), 0, 0)
    send({ type: 'done', blob: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 }) })
  } catch (error) {
    ready = null
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
