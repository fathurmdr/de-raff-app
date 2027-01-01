import { detectDocument, DETECT_SIZE } from './detect'
import { filters, type FilterId } from './enhance'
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
  filter: FilterId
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

async function load(key: string, photo: Blob): Promise<Raster> {
  if (source?.key === key) return source.raster
  source = null
  flattened = null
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
  const flatKey = JSON.stringify([o.key, o.corners, o.rotation, o.maxSide])
  if (flattened?.key !== flatKey) {
    const quad = rotateQuad(scaleQuad(o.corners, raster.width, raster.height), o.rotation)
    flattened = { key: flatKey, raster: warp(raster, quad, o.maxSide) }
  }
  const result = filters[o.filter](flattened.raster)
  const blob = await toCanvas(result).convertToBlob({ type: 'image/jpeg', quality: o.quality ?? 0.85 })
  return { blob, width: result.width, height: result.height }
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
