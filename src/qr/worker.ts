import { FORMATS, toCode, type Code } from './formats'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

// The library would otherwise get this file from a CDN.
prepareZXingModule({ overrides: { locateFile: () => new URL(wasmUrl, self.location.href).href } })

/** Keeps a 12 megapixel photo from taking seconds. Codes stay large enough to read. */
const MAX_PHOTO = 2400

async function toImageData(photo: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(photo)
  const scale = Math.min(1, MAX_PHOTO / Math.max(bitmap.width, bitmap.height))
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; image: ImageData | Blob }>) => {
  const { id, image } = data
  try {
    const pixels = image instanceof Blob ? await toImageData(image) : image
    const [found] = await readBarcodes(pixels, { formats: FORMATS, maxNumberOfSymbols: 1 })
    const code: Code | null = found ? toCode(found) : null
    self.postMessage({ id, code })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
}
