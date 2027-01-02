import { isCardShape } from './enhance'
import { createRaster, type Raster } from './types'

/**
 * Makes text darker and crisper, and leaves the pattern of an ID card, portraits and grain
 * alone. Ordinary image processing, so no model and nothing to download.
 *
 * Works in strips, because the whole page at once would take some 200 MB on a phone.
 */
export function sharpenText(img: Raster): Raster {
  const { width: w, height: h } = img
  // Tuned on a card of 2194 px. On a sheet of paper the same letters are far smaller.
  const card = isCardShape(w, h)
  const unit = Math.max(w, h) / (card ? 2194 : 5000)
  const paper = paperBrightness(img, unit)
  const out = createRaster(w, h)
  // As far as the filters below reach, so the strips join without a seam.
  const margin = Math.ceil(50 * unit) + 12
  for (let top = 0; top < h; top += STRIP) {
    const from = Math.max(0, top - margin)
    const to = Math.min(h, top + STRIP + margin)
    const strip = sharpenStrip(img.data.subarray(from * w * 4, to * w * 4), w, to - from, unit, paper, card)
    const end = Math.min(h, top + STRIP)
    out.data.set(strip.subarray((top - from) * w * 4, (end - from) * w * 4), top * w * 4)
  }
  return out
}

const STRIP = 400

/** Mixes the sharpened page in: 0 is the page as it was, 1 fully sharpened. */
export function mix(page: Raster, sharpened: Raster, amount: number): Raster {
  if (amount >= 1) return sharpened
  const out = createRaster(page.width, page.height)
  for (let i = 0; i < out.data.length; i++) out.data[i] = page.data[i] + (sharpened.data[i] - page.data[i]) * amount
  return out
}

const smoothstep = (lo: number, hi: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

function sharpenStrip(data: Uint8ClampedArray, w: number, h: number, unit: number, paper: number, card: boolean) {
  const n = w * h
  let lum = new Float32Array(n)
  let red = new Float32Array(n)
  let blue = new Float32Array(n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    lum[i] = data[p] * 0.3 + data[p + 1] * 0.586 + data[p + 2] * 0.114
    red[i] = data[p] - lum[i]
    blue[i] = data[p + 2] - lum[i]
  }
  red = gauss(red, w, h, 2.2 * unit)
  blue = gauss(blue, w, h, 2.2 * unit)
  lum = calm(lum, w, h, 1.8 * unit, 14)
  const base = gauss(lum, w, h, 1.1 * unit)
  const around = background(base, w, h, unit)

  const text = card ? textOnCard(base, around, w, h, unit, paper) : null

  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const b = around[i]
    const v = base[i]
    const depth = 1 - v / Math.max(1, b)
    // On paper every pixel darkens by its own depth alone. Picking out the clearly dark strokes, as on
    // a card, leaves thin or blurred letters half black and half gray.
    const ink = text ? smoothstep(0.24, 0.44, depth) : smoothstep(0.1, 0.55, depth)
    // Only what is as faint as the card's pattern gets lighter. Anything darker may be a worn
    // stroke, and erasing that would turn one letter or digit into another.
    const faint = text ? b + (v - b) * (0.45 + 0.55 * smoothstep(0.08, 0.17, depth)) : v
    const target = faint * (1 - ink) + Math.min(v, b * 0.25) * ink
    const y = lum[i] + (target - lum[i]) * (text ? text[i] : 1) * smoothstep(0.62, 0.8, b / paper)
    const k = (y + 8) / (lum[i] + 8)
    const r = y + red[i] * k
    const bl = y + blue[i] * k
    out[p] = r
    out[p + 1] = (y - r * 0.3 - bl * 0.114) / 0.586
    out[p + 2] = bl
    out[p + 3] = 255
  }
  return out
}

/**
 * Where a card has text: clearly darker than what is around it, which its printed pattern is not,
 * and on a bright part, so not in the portrait.
 */
function textOnCard(base: Float32Array, around: Float32Array, w: number, h: number, unit: number, paper: number) {
  const text = new Float32Array(base.length)
  for (let i = 0; i < text.length; i++) {
    if (1 - base[i] / Math.max(1, around[i]) > 0.42) text[i] = smoothstep(0.62, 0.8, around[i] / paper)
  }
  return gauss(extreme(text, w, h, Math.max(1, Math.round(3.5 * unit)), 1), w, h, 2 * unit)
}

/** The page with the text wiped out. */
function background(base: Float32Array, w: number, h: number, unit: number) {
  const r = Math.max(2, Math.round(11 * unit))
  return gauss(extreme(extreme(base, w, h, r, 1), w, h, r, -1), w, h, 4 * unit)
}

/** How bright the brighter part of the page is, measured on a small copy. */
function paperBrightness({ width, height, data }: Raster, unit: number): number {
  const step = Math.max(1, Math.round(4 * unit))
  const w = Math.floor(width / step)
  const h = Math.floor(height / step)
  const small = new Float32Array(w * h)
  for (let y = 0; y < h * step; y++) {
    for (let x = 0; x < w * step; x++) {
      const p = (y * width + x) * 4
      small[((y / step) | 0) * w + ((x / step) | 0)] += data[p] * 0.3 + data[p + 1] * 0.586 + data[p + 2] * 0.114
    }
  }
  for (let i = 0; i < small.length; i++) small[i] /= step * step
  const sorted = background(small, w, h, unit / step).sort()
  return Math.max(1, sorted[Math.floor(sorted.length * 0.8)])
}

function gauss(src: Float32Array, w: number, h: number, sigma: number): Float32Array<ArrayBuffer> {
  const r = Math.max(1, Math.ceil(sigma * 2.5))
  const kernel = new Float32Array(2 * r + 1)
  let sum = 0
  for (let i = -r; i <= r; i++) sum += kernel[i + r] = Math.exp((-i * i) / (2 * sigma * sigma))
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum
  const rows = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  for (let y = 0; y < h; y++) {
    const at = y * w
    for (let x = 0; x < w; x++) {
      let v = 0
      if (x >= r && x < w - r) for (let i = -r; i <= r; i++) v += src[at + x + i] * kernel[i + r]
      else for (let i = -r; i <= r; i++) v += src[at + Math.min(w - 1, Math.max(0, x + i))] * kernel[i + r]
      rows[at + x] = v
    }
  }
  for (let y = 0; y < h; y++) {
    for (let i = -r; i <= r; i++) {
      const from = Math.min(h - 1, Math.max(0, y + i)) * w
      const k = kernel[i + r]
      for (let x = 0; x < w; x++) out[y * w + x] += rows[from + x] * k
    }
  }
  return out
}

/** Max (sign 1) or min (sign -1) over a square. Takes as long for a large square as for a small one (van Herk). */
function extreme(src: Float32Array, w: number, h: number, r: number, sign: 1 | -1): Float32Array<ArrayBuffer> {
  const size = 2 * r + 1
  const ahead = new Float32Array(Math.max(w, h) + 2 * r)
  const behind = new Float32Array(ahead.length)
  const line = (input: Float32Array, out: Float32Array, n: number, base: number, step: number) => {
    const m = n + 2 * r
    const at = (i: number) => sign * input[base + Math.min(n - 1, Math.max(0, i - r)) * step]
    for (let i = 0; i < m; i++) ahead[i] = i % size ? Math.max(ahead[i - 1], at(i)) : at(i)
    for (let i = m - 1; i >= 0; i--) {
      behind[i] = i === m - 1 || i % size === size - 1 ? at(i) : Math.max(behind[i + 1], at(i))
    }
    for (let i = 0; i < n; i++) out[base + i * step] = sign * Math.max(behind[i], ahead[i + 2 * r])
  }
  const rows = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  for (let y = 0; y < h; y++) line(src, rows, w, y * w, 1)
  for (let x = 0; x < w; x++) line(rows, out, h, x, w)
  return out
}

/** Takes out grain and keeps edges (a bilateral filter). */
function calm(src: Float32Array, w: number, h: number, sigma: number, range: number): Float32Array<ArrayBuffer> {
  const r = Math.max(1, Math.round(2 * sigma))
  const out = Float32Array.from(src)
  const alike = new Float32Array(256)
  for (let i = 0; i < 256; i++) alike[i] = Math.exp((-i * i) / (2 * range * range))
  const offsets: number[] = []
  const weights: number[] = []
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      if (x * x + y * y > r * r) continue
      offsets.push(y * w + x)
      weights.push(Math.exp(-(x * x + y * y) / (2 * sigma * sigma)))
    }
  }
  for (let y = r; y < h - r; y++) {
    for (let x = r; x < w - r; x++) {
      const i = y * w + x
      let sum = 0
      let total = 0
      for (let j = 0; j < offsets.length; j++) {
        const v = src[i + offsets[j]]
        const f = weights[j] * alike[Math.abs(v - src[i]) | 0]
        sum += v * f
        total += f
      }
      out[i] = sum / total
    }
  }
  return out
}
