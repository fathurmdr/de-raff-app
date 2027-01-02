import { detectDocument, DETECT_SIZE } from './detect'
import { applyAdjust, NO_ADJUST, type Adjust } from './adjust'
import { mix, sharpenText } from './sharpen'
import { filters, type Look } from './enhance'
import { rotateRaster, scaleQuad } from './geometry'
import { warp } from './warp'
import type { Quad, Raster, Rotation } from './types'

/** Keeps memory in check on phones, and stays under the canvas size limit of iOS. */
const MAX_SOURCE = 3600

/** A picture that is turned by `rotation` compared to the crop. */
export interface Turned {
  blob: Blob
  rotation: Rotation
}

export interface RenderOptions {
  /** Identifies the photo, so it is decoded only once while it is being edited. */
  key: string
  photo: Blob
  corners: Quad
  rotation: Rotation
  filter: Look
  adjust?: Adjust
  /** The page as cleaned by the AI model. Needed for the 'ai' look. */
  enhanced?: Turned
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

/** The straightened page in one size, and what the filters made of it. */
interface Sheet {
  key: string
  plain: Raster
  /**
   * Before manual adjustments and before turning, so neither a slider nor the rotate button runs a
   * filter again. Small sizes keep every look for the filter buttons, larger ones only the last
   * and the untouched page.
   */
  looks: Map<string, { raster: Raster; sharpened?: Raster; enhanced?: Blob }>
}
const sheets = new Map<number, Sheet>()
/** Sizes up to the preview are kept, sizes up to a thumbnail with every look. */
const KEEP_SIDE = 1400
const SMALL_SIDE = 480

async function load(key: string, photo: Blob): Promise<Raster> {
  if (source?.key === key) return source.raster
  source = null
  sheets.clear()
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
  const size = o.maxSide
  const flatKey = JSON.stringify(o.corners)
  let sheet = sheets.get(size)
  if (sheet?.key !== flatKey) {
    sheets.delete(size)
    sheet = { key: flatKey, plain: warp(raster, scaleQuad(o.corners, raster.width, raster.height), size), looks: new Map() }
    // A full size page takes too much memory to hold on to.
    if (size <= KEEP_SIDE) sheets.set(size, sheet)
  }
  const { plain, looks } = sheet
  const adjust = o.adjust ?? NO_ADJUST
  const lookKey = o.filter === 'bw' ? `bw ${adjust.weight}` : o.filter
  let look = looks.get(lookKey)
  if (!look || look.enhanced !== o.enhanced?.blob) {
    // 'original' takes no extra memory, and is drawn in between for comparing.
    if (size > SMALL_SIDE && o.filter !== 'original') for (const k of looks.keys()) if (k !== 'original') looks.delete(k)
    const filtered = o.filter === 'ai' ? await decodeTo(o.enhanced, plain) : filters[o.filter](plain, adjust)
    look = { raster: filtered, enhanced: o.enhanced?.blob }
    looks.set(lookKey, look)
  }
  const gray = o.filter === 'gray' || o.filter === 'bw'
  let result = look.raster
  // Black and white has its own control for how heavy the text is.
  if (adjust.sharpness && o.filter !== 'bw') result = mix(result, (look.sharpened ??= sharpenText(result)), adjust.sharpness)
  result = rotateRaster(applyAdjust(plain, result, adjust, gray), o.rotation)
  const blob = await toCanvas(result).convertToBlob({ type: 'image/jpeg', quality: o.quality ?? 0.85 })
  return { blob, width: result.width, height: result.height }
}

/** Decodes the AI result upright and at exactly the size of the page, so the two can be mixed. */
async function decodeTo(image: Turned | undefined, { width, height }: Raster): Promise<Raster> {
  if (!image) throw new Error('Hasil AI belum ada')
  const sideways = image.rotation % 180 !== 0
  const canvas = sideways ? new OffscreenCanvas(height, width) : new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  const bitmap = await createImageBitmap(image.blob)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const raster = ctx.getImageData(0, 0, canvas.width, canvas.height) as Raster
  return rotateRaster(raster, ((360 - image.rotation) % 360) as Rotation)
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
