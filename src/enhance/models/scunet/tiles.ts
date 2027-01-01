import { createRaster, type Raster } from '../../../imaging/types'

/** The network takes tiles of exactly this size. */
export const TILE = 256
/** Left out around every tile, because the network knows too little about the edges. */
const MARGIN = 16
const STEP = TILE - 2 * MARGIN

/** Takes and returns separate red, green and blue planes of one tile, 0..1. */
export type RunTile = (planes: Float32Array<ArrayBuffer>) => Promise<Float32Array>

/** Runs a picture through the network, tile by tile. */
export async function runTiles(img: Raster, run: RunTile, onProgress: (fraction: number) => void): Promise<Raster> {
  const out = createRaster(img.width, img.height)
  const columns = Math.ceil(img.width / STEP)
  const rows = Math.ceil(img.height / STEP)
  for (let i = 0; i < columns * rows; i++) {
    const x0 = (i % columns) * STEP
    const y0 = Math.floor(i / columns) * STEP
    paste(out, await run(cut(img, x0, y0)), x0, y0)
    onProgress((i + 1) / (columns * rows))
  }
  return out
}

/** Mirrors positions outside the picture back into it. */
function mirror(v: number, size: number): number {
  const m = v < 0 ? -v : v >= size ? 2 * size - 2 - v : v
  return Math.min(size - 1, Math.max(0, m))
}

function cut(img: Raster, x0: number, y0: number) {
  const n = TILE * TILE
  const planes = new Float32Array(n * 3)
  for (let y = 0; y < TILE; y++) {
    const row = mirror(y0 + y - MARGIN, img.height) * img.width
    for (let x = 0; x < TILE; x++) {
      const i = (row + mirror(x0 + x - MARGIN, img.width)) * 4
      for (let c = 0; c < 3; c++) planes[c * n + y * TILE + x] = img.data[i + c] / 255
    }
  }
  return planes
}

function paste(out: Raster, planes: Float32Array, x0: number, y0: number) {
  const n = TILE * TILE
  const w = Math.min(STEP, out.width - x0)
  const h = Math.min(STEP, out.height - y0)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = ((y0 + y) * out.width + x0 + x) * 4
      const i = (y + MARGIN) * TILE + x + MARGIN
      // The array clamps and rounds.
      for (let c = 0; c < 3; c++) out.data[o + c] = planes[c * n + i] * 255
      out.data[o + 3] = 255
    }
  }
}

/** Detail weaker than about this (0..255) counts as grain, and stronger as text or a line. */
const GRAIN = 14

/**
 * The network works on a smaller copy. Enlarging its output would blur the text, so detail
 * that got lost in shrinking is put back from the page, except where it is as weak as grain.
 */
export function restoreDetail(page: Raster, small: Raster, clean: Raster): Raster {
  if (page.width === small.width && page.height === small.height) return clean
  const out = createRaster(page.width, page.height)
  const sx = small.width / page.width
  const sy = small.height / page.height
  for (let y = 0; y < page.height; y++) {
    const fy = Math.min(small.height - 1, Math.max(0, (y + 0.5) * sy - 0.5))
    const y0 = fy | 0
    const top = y0 * small.width
    const bottom = Math.min(small.height - 1, y0 + 1) * small.width
    const ty = fy - y0
    for (let x = 0; x < page.width; x++) {
      const fx = Math.min(small.width - 1, Math.max(0, (x + 0.5) * sx - 0.5))
      const x0 = fx | 0
      const x1 = Math.min(small.width - 1, x0 + 1)
      const tx = fx - x0
      const a = (1 - tx) * (1 - ty)
      const b = tx * (1 - ty)
      const d = (1 - tx) * ty
      const e = tx * ty
      const o = (y * page.width + x) * 4
      const p = [(top + x0) * 4, (top + x1) * 4, (bottom + x0) * 4, (bottom + x1) * 4]
      const at = (s: Uint8ClampedArray, c: number) =>
        s[p[0] + c] * a + s[p[1] + c] * b + s[p[2] + c] * d + s[p[3] + c] * e
      for (let c = 0; c < 3; c++) {
        const detail = page.data[o + c] - at(small.data, c)
        const power = detail * detail
        out.data[o + c] = at(clean.data, c) + (detail * power) / (power + GRAIN * GRAIN)
      }
      out.data[o + 3] = 255
    }
  }
  return out
}

/** The network only takes out grain, so its output has to stay close to what went in. */
export function looksRight(before: Float32Array, after: Float32Array): boolean {
  let sum = 0
  for (let i = 0; i < before.length; i++) sum += Math.abs(before[i] - after[i])
  // Also false when there is a NaN in there.
  return sum / before.length < 0.08
}
