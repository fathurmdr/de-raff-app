import type { Raster } from '../imaging/types'

/** A copy that is at most `maxSide` long, or the page itself when it is small enough. */
export function shrink(page: Raster, maxSide: number): Raster {
  const scale = Math.min(1, maxSide / Math.max(page.width, page.height))
  if (scale === 1) return page
  const from = new OffscreenCanvas(page.width, page.height)
  from.getContext('2d')!.putImageData(new ImageData(page.data, page.width, page.height), 0, 0)
  const to = new OffscreenCanvas(Math.round(page.width * scale), Math.round(page.height * scale))
  const ctx = to.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(from, 0, 0, to.width, to.height)
  return ctx.getImageData(0, 0, to.width, to.height) as Raster
}
