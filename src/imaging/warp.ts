import { distance, estimateAspect, unitSquareToQuad } from './geometry'
import { createRaster, type Quad, type Raster } from './types'

/** Shaves a hair off each side, so no sliver of the table shows up as a dark line. */
const TRIM = 0.004

/** Cuts the quad out of the photo and flattens it into a straight rectangle. */
export function warp(src: Raster, quad: Quad, maxSide: number): Raster {
  const [tl, tr, br, bl] = quad
  const aspect = estimateAspect(quad, src.width, src.height)
  let height = Math.max(distance(tl, bl), distance(tr, br))
  let width = height * aspect
  const longestTop = Math.max(distance(tl, tr), distance(bl, br))
  if (width < longestTop) {
    width = longestTop
    height = width / aspect
  }
  const scale = Math.min(1, maxSide / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))

  const out = createRaster(w, h)
  const m = unitSquareToQuad(quad)
  const s = src.data
  const d = out.data
  const maxX = src.width - 1
  const maxY = src.height - 1
  let o = 0
  for (let y = 0; y < h; y++) {
    const v = TRIM + ((1 - 2 * TRIM) * (y + 0.5)) / h
    for (let x = 0; x < w; x++) {
      const u = TRIM + ((1 - 2 * TRIM) * (x + 0.5)) / w
      const k = 1 / (m.g * u + m.h * v + 1)
      const sx = Math.min(maxX, Math.max(0, (m.a * u + m.b * v + m.c) * k - 0.5))
      const sy = Math.min(maxY, Math.max(0, (m.d * u + m.e * v + m.f) * k - 0.5))
      const x0 = sx | 0
      const y0 = sy | 0
      const fx = sx - x0
      const fy = sy - y0
      const i00 = (y0 * src.width + x0) * 4
      const i10 = x0 < maxX ? i00 + 4 : i00
      const down = y0 < maxY ? src.width * 4 : 0
      const w00 = (1 - fx) * (1 - fy)
      const w10 = fx * (1 - fy)
      const w01 = (1 - fx) * fy
      const w11 = fx * fy
      for (let c = 0; c < 3; c++) {
        d[o + c] =
          s[i00 + c] * w00 + s[i10 + c] * w10 + s[i00 + down + c] * w01 + s[i10 + down + c] * w11
      }
      d[o + 3] = 255
      o += 4
    }
  }
  return out
}
