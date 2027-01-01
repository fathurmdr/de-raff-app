import type { Raster } from '../imaging/types'
import { activeModel } from './active'
import { fetchFiles } from './files'
import type { Enhance } from './model'

export type Message = { type: 'progress'; fraction: number } | { type: 'done'; blob: Blob } | { type: 'error'; message: string }

const send = (message: Message) => self.postMessage(message)

let ready: Promise<Enhance> | null = null

self.onmessage = async (event: MessageEvent<Blob>) => {
  try {
    ready ??= fetchFiles(activeModel.files, (fraction) => send({ type: 'progress', fraction })).then(activeModel.load)
    const enhance = await ready
    const bitmap = await createImageBitmap(event.data)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    const result = await enhance(ctx.getImageData(0, 0, canvas.width, canvas.height) as Raster)
    ctx.putImageData(new ImageData(result.data, result.width, result.height), 0, 0)
    send({ type: 'done', blob: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 }) })
  } catch (error) {
    ready = null
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
