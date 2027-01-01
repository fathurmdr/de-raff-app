import { detectDocument, DETECT_SIZE } from './detect'
import { applyAdjust, NO_ADJUST, type Adjust } from './adjust'
import { filters, type Look } from './enhance'
import { rotateQuad, scaleQuad } from './geometry'
import { warp } from './warp'
import type { Quad, Raster, Rotation } from './types'

/** Keeps memory in check on phones, and stays under the canvas size limit of iOS. */
const MAX_SOURCE = 3600

export interface RenderOptions {
  /** Identifies the photo, so it is decoded only once while it is being edited. */
  key: string
  photo: Blob
  corners: Quad
  rotation: Rotation
  filter: Look
  adjust?: Adjust
  /** The straightened page without grain, at rotation 0. Used instead of the photo when given. */
  smoothed?: Blob
  /** The page as cleaned by the AI model. Needed for the 'ai' look. */
  enhanced?: Blob
  maxSide: number
  /** JPEG quality, 0..1. */
  quality?: number
}

export type Request =
  | { type: 'detectFrame'; frame: Raster }
  | { type: 'detectPhoto'; key: string; photo: Blob }
  | { type: 'render'; options: RenderOptions }

export interface Rendered {
  blob: Blob
  width: number
  height: number
}

let source: { key: string; raster: Raster } | null = null
let flattened: { key: string; raster: Raster } | null = null
/** Before manual adjustments, so moving a slider does not run the filter again. */
let filtered: { key: string; raster: Raster } | null = null

async function load(key: string, photo: Blob): Promise<Raster> {
  if (source?.key === key) return source.raster
  source = null
  flattened = null
  filtered = null
  const bitmap = await createImageBitmap(photo)
  const raster = read(bitmap, MAX_SOURCE)
  bitmap.close()
  source = { key, raster }
  return raster
}

function read(image: ImageBitmap | OffscreenCanvas, maxSide: number): Raster {
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height) as Raster
}

function toCanvas(raster: Raster): OffscreenCanvas {
  const canvas = new OffscreenCanvas(raster.width, raster.height)
  canvas.getContext('2d')!.putImageData(new ImageData(raster.data, raster.width, raster.height), 0, 0)
  return canvas
}

function detect(small: Raster): Quad | null {
  const quad = detectDocument(small)
  return quad && scaleQuad(quad, 1 / (small.width - 1), 1 / (small.height - 1))
}

async function render(o: RenderOptions): Promise<Rendered> {
  const raster = await load(o.key, o.photo)
  const flatKey = JSON.stringify([o.key, o.corners, o.rotation, o.maxSide, !!o.smoothed])
  if (flattened?.key !== flatKey && o.smoothed) {
    flattened = { key: flatKey, raster: await decodeRotated(o.smoothed, o.rotation, o.maxSide) }
  } else if (flattened?.key !== flatKey) {
    const quad = rotateQuad(scaleQuad(o.corners, raster.width, raster.height), o.rotation)
    flattened = { key: flatKey, raster: warp(raster, quad, o.maxSide) }
  }
  const plain = flattened.raster
  const adjust = o.adjust ?? NO_ADJUST
  const lookKey = JSON.stringify([flatKey, o.filter, o.filter === 'bw' && adjust.weight])
  if (filtered?.key !== lookKey) {
    const raster = o.filter === 'ai' ? await decodeTo(o.enhanced, plain) : filters[o.filter](plain, adjust)
    filtered = { key: lookKey, raster }
  }
  const gray = o.filter === 'gray' || o.filter === 'bw'
  const result = applyAdjust(plain, filtered.raster, adjust, gray)
  const blob = await toCanvas(result).convertToBlob({ type: 'image/jpeg', quality: o.quality ?? 0.85 })
  return { blob, width: result.width, height: result.height }
}

async function decodeRotated(image: Blob, rotation: Rotation, maxSide: number): Promise<Raster> {
  const bitmap = await createImageBitmap(image)
  const sideways = rotation % 180 !== 0
  const canvas = new OffscreenCanvas(sideways ? bitmap.height : bitmap.width, sideways ? bitmap.width : bitmap.height)
  const ctx = canvas.getContext('2d')!
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((rotation * Math.PI) / 180)
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  bitmap.close()
  return read(canvas, maxSide)
}

/** Decodes an image at exactly the size of another one, so the two can be mixed. */
async function decodeTo(image: Blob | undefined, { width, height }: Raster): Promise<Raster> {
  if (!image) throw new Error('Hasil AI belum ada')
  const bitmap = await createImageBitmap(image)
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  return ctx.getImageData(0, 0, width, height) as Raster
}

async function handle(req: Request): Promise<unknown> {
  switch (req.type) {
    case 'detectFrame':
      return detect(req.frame)
    case 'detectPhoto':
      return detect(read(toCanvas(await load(req.key, req.photo)), DETECT_SIZE))
    case 'render':
      return render(req.options)
  }
}

// One job at a time: jobs share the cached photo, and a phone has little memory to spare.
let queue: Promise<void> = Promise.resolve()
self.onmessage = (event: MessageEvent<{ id: number; req: Request }>) => {
  const { id, req } = event.data
  queue = queue.then(async () => {
    try {
      self.postMessage({ id, result: await handle(req) })
    } catch (error) {
      self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
    }
  })
}
