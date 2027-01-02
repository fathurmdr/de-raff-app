import { filters, cardRatioError } from '../imaging/enhance'
import { NO_ADJUST } from '../imaging/adjust'
import type { Raster } from '../imaging/types'

/**
 * Models for documents expect white paper, so they bleach the print on ID cards. For a
 * colored card, this takes the brightness from the model and the colors from the photo.
 * Anything else is returned as the model made it.
 */
export function keepCardColors(page: Raster, cleaned: Raster): Raster {
  if (!mayBeCard(page.width, page.height) || !isColored(page, cleaned)) return cleaned
  const photo = filters.color(page, NO_ADJUST).data
  const out = cleaned.data
  for (let i = 0; i < out.length; i += 4) {
    const before = brightness(photo, i)
    // Below full white, because a color at full brightness looks washed out.
    const after = brightness(out, i) * 0.83
    const light = after * 0.75 + before * 0.25
    // Where the model took out dirt or a shadow, the color of that should go too.
    const color = Math.min(1, Math.max(0, (before / Math.max(after, 40) - 0.55) / 0.3))
    const gain = light / Math.max(before, 20)
    const max = Math.max(photo[i], photo[i + 1], photo[i + 2]) * gain
    // Less color instead of clipping, which would change the hue.
    const fit = max > 255 ? (255 - light) / (max - light) : 1
    for (let c = 0; c < 3; c++) out[i + c] = light + (photo[i + c] * gain - light) * Math.min(color, fit)
  }
  return cleaned
}

/** Wider than the check for new scans, because a crop by hand is rarely exact. Still excludes A4. */
export const mayBeCard = (width: number, height: number) => cardRatioError(width, height) < 0.08

const brightness = (d: Uint8ClampedArray, i: number) => d[i] * 0.3 + d[i + 1] * 0.586 + d[i + 2] * 0.114

/**
 * True when the background is printed in color. White paper can look tinted too, but then
 * it is the light, which is weak and about the same everywhere.
 */
export function isColored({ width, height, data }: Raster, cleaned: Raster): boolean {
  const cell = Math.max(8, Math.round(Math.max(width, height) / 80))
  const step = Math.max(1, cell >> 3)
  const tints: number[] = []
  for (let top = 0; top + cell <= height; top += cell) {
    for (let left = 0; left + cell <= width; left += cell) {
      let red = 0
      let blue = 0
      let paper = 0
      let seen = 0
      for (let y = top; y < top + cell; y += step) {
        for (let x = left; x < left + cell; x += step) {
          const i = (y * width + x) * 4
          seen++
          // What the model made white is background, not ink or a portrait.
          if (brightness(cleaned.data, i) < 230) continue
          paper++
          red += data[i]
          blue += data[i + 2]
        }
      }
      if (paper > seen / 2) tints.push(Math.log((red + 1) / (blue + 1)))
    }
  }
  if (tints.length < 20) return false
  tints.sort((a, b) => a - b)
  const at = (share: number) => tints[Math.floor((tints.length - 1) * share)]
  return at(0.95) - at(0.05) > 0.09 || Math.abs(at(0.5)) > 0.18
}
