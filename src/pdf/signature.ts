import { release } from './open'

/** A signature on a transparent background, cut to the ink. */
export type Signature = HTMLCanvasElement

/** Crops to what is drawn. Null when there is nothing. */
export function trim(canvas: HTMLCanvasElement): Signature | null {
  const { width, height } = canvas
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 24) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      bottom = y
    }
  }
  if (right - left < 4 && bottom - top < 4) return null
  const pad = Math.round(Math.max(right - left, bottom - top) * 0.03)
  const out = document.createElement('canvas')
  out.width = right - left + 1 + pad * 2
  out.height = bottom - top + 1 + pad * 2
  out.getContext('2d')!.drawImage(canvas, pad - left, pad - top)
  return out
}

export async function fromImage(image: Blob): Promise<Signature> {
  const bitmap = await createImageBitmap(image)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvas
}

/** Takes the ink from a photo of a signature on paper, and leaves out the paper and its shadows. */
export async function fromPhoto(photo: Blob): Promise<Signature | null> {
  const bitmap = await createImageBitmap(photo)
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  const width = (canvas.width = Math.max(1, Math.round(bitmap.width * scale)))
  const height = (canvas.height = Math.max(1, Math.round(bitmap.height * scale)))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const image = ctx.getImageData(0, 0, width, height)
  inkOnly(image.data, width, height)
  ctx.putImageData(image, 0, 0)
  const signature = trim(canvas)
  release(canvas)
  return signature
}

/** Makes everything transparent that is about as light as the paper around it. */
export function inkOnly(data: Uint8ClampedArray, width: number, height: number) {
  const light = new Float32Array(width * height)
  for (let i = 0; i < light.length; i++) {
    light[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2]
  }
  // The lightest spot of each block is the paper there. Blended between blocks, it follows shadows.
  const block = Math.max(8, Math.round(Math.max(width, height) / 24))
  const columns = Math.ceil(width / block)
  const rows = Math.ceil(height / block)
  const paper = new Float32Array(columns * rows)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = Math.floor(y / block) * columns + Math.floor(x / block)
      paper[at] = Math.max(paper[at], light[y * width + x])
    }
  }
  const at = (column: number, row: number) =>
    paper[Math.min(rows - 1, Math.max(0, row)) * columns + Math.min(columns - 1, Math.max(0, column))]
  for (let y = 0; y < height; y++) {
    const fy = y / block - 0.5
    const row = Math.floor(fy)
    for (let x = 0; x < width; x++) {
      const fx = x / block - 0.5
      const column = Math.floor(fx)
      const top = at(column, row) * (1 - fx + column) + at(column + 1, row) * (fx - column)
      const low = at(column, row + 1) * (1 - fx + column) + at(column + 1, row + 1) * (fx - column)
      const here = top * (1 - fy + row) + low * (fy - row)
      const dark = 1 - light[y * width + x] / Math.max(1, here)
      data[(y * width + x) * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, (dark - 0.18) / 0.22)))
    }
  }
}
