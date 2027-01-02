import { createRaster, type Raster } from './types'

/** Manual fine tuning on top of a filter. `strength` and `sharpness` run from 0 to 1, the rest from -1 to 1. */
export interface Adjust {
  /** How much of the filter to use: 0 is the plain photo, 1 the full filter. */
  strength: number
  /** How much crisper the text gets. */
  sharpness: number
  brightness: number
  contrast: number
  saturation: number
  /** Thickness of the text. Only for black and white. */
  weight: number
}

export const NO_ADJUST: Adjust = { strength: 1, sharpness: 0, brightness: 0, contrast: 0, saturation: 0, weight: 0 }

export const isAdjusted = (a: Adjust) =>
  a.strength !== 1 || a.sharpness !== 0 || a.brightness !== 0 || a.contrast !== 0 || a.saturation !== 0 || a.weight !== 0

/** Fills in what did not exist yet when a page was saved. */
export const fullAdjust = (saved: Partial<Adjust> | undefined): Adjust => ({ ...NO_ADJUST, ...saved })

/** Sharpening is done before this, see ./sharpen.ts. `gray` keeps the result gray, also when it is mixed with a color photo. */
export function applyAdjust(plain: Raster, filtered: Raster, a: Adjust, gray: boolean): Raster {
  if (!isAdjusted(a)) return filtered
  // Brightness bends the curve instead of shifting it, so white paper stays white.
  const gamma = 2 ** -a.brightness
  const slope = 2 ** a.contrast
  const curve = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    const v = 255 * (i / 255) ** gamma
    curve[i] = Math.min(255, Math.max(0, (v - 128) * slope + 128))
  }
  const color = 1 + a.saturation
  const from = plain.data
  const to = filtered.data
  const out = createRaster(filtered.width, filtered.height)
  const px = [0, 0, 0]
  for (let i = 0; i < to.length; i += 4) {
    const plainGray = gray ? from[i] * 0.3 + from[i + 1] * 0.586 + from[i + 2] * 0.114 : 0
    for (let c = 0; c < 3; c++) {
      const base = gray ? plainGray : from[i + c]
      px[c] = curve[Math.round(base + (to[i + c] - base) * a.strength)]
    }
    const lum = px[0] * 0.3 + px[1] * 0.586 + px[2] * 0.114
    for (let c = 0; c < 3; c++) out.data[i + c] = lum + (px[c] - lum) * color
    out.data[i + 3] = 255
  }
  return out
}
