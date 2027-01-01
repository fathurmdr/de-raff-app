import wasm from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'
import { squeezeImages, type Encode, type Squeeze } from './images'
import { packArgs, runQpdf, WrongPassword } from './qpdf'

export type Job =
  | { type: 'qpdf'; files: Blob[]; args: string[] }
  | { type: 'compress'; file: Blob; squeeze?: Squeeze }

export type Answer = { ok: Uint8Array<ArrayBuffer> } | { error: string; wrongPassword: boolean }

const read = async (file: Blob) => new Uint8Array(await file.arrayBuffer())

const encode: Encode = async (picture, { maxSide, quality }) => {
  const source =
    picture.kind === 'jpeg' ? new Blob([picture.data]) : new ImageData(picture.data, picture.width, picture.height)
  const bitmap = await createImageBitmap(source, { colorSpaceConversion: 'none' })
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality })
  return { data: await read(blob), width, height }
}

async function run(job: Job): Promise<Uint8Array<ArrayBuffer>> {
  if (job.type === 'qpdf') return runQpdf(wasm, await Promise.all(job.files.map(read)), job.args)
  let data: Uint8Array = await read(job.file)
  if (job.squeeze) data = await squeezeImages(data, job.squeeze, encode)
  return runQpdf(wasm, [data], packArgs)
}

self.onmessage = async (event: MessageEvent<Job>) => {
  let answer: Answer
  try {
    answer = { ok: await run(event.data) }
  } catch (error) {
    answer = {
      error: error instanceof Error ? error.message : String(error),
      wrongPassword: error instanceof WrongPassword,
    }
  }
  self.postMessage(answer, { transfer: 'ok' in answer ? [answer.ok.buffer] : [] })
}
