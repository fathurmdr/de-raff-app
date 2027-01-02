import type { Adjust } from './adjust'
import { createRaster, type Raster } from './types'

/**
 * Filters for a straightened page, done with plain image processing.
 * The AI filter is separate, see src/enhance.
 */
export type FilterId = 'original' | 'auto' | 'color' | 'gray' | 'bw'

/** Everything a page can look like: a filter from here, or the AI model (see src/enhance). */
export type Look = FilterId | 'ai'

export const filters: Record<FilterId, (img: Raster, adjust: Adjust) => Raster> = {
  original: (img) => img,
  auto: (img) => clean(img, 'color'),
  color: brighten,
  gray: (img) => clean(img, 'gray'),
  bw: (img, { weight }) => clean(img, 'bw', weight),
}

interface Background {
  cols: number
  rows: number
  cell: number
  /** RGB of the blank paper in each cell. */
  rgb: Float32Array
}

function gridFilter(
  src: Float32Array,
  cols: number,
  rows: number,
  channels: number,
  radius: number,
  pick: 'max' | 'min' | 'mean',
): Float32Array<ArrayBuffer> {
  // Max, min and mean over a square all split into a row pass and a column pass.
  const run = (input: Float32Array, dx: number, dy: number) => {
    const out = new Float32Array(input.length)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        for (let ch = 0; ch < channels; ch++) {
          let acc = pick === 'max' ? -Infinity : pick === 'min' ? Infinity : 0
          let n = 0
          for (let k = -radius; k <= radius; k++) {
            const y = r + k * dy
            const x = c + k * dx
            if (x < 0 || y < 0 || x >= cols || y >= rows) continue
            const v = input[(y * cols + x) * channels + ch]
            acc = pick === 'max' ? Math.max(acc, v) : pick === 'min' ? Math.min(acc, v) : acc + v
            n++
          }
          out[(r * cols + c) * channels + ch] = pick === 'mean' ? acc / n : acc
        }
      }
    }
    return out
  }
  return run(run(src, 1, 0), 0, 1)
}

const closing = (src: Float32Array, cols: number, rows: number, channels: number, radius: number) =>
  gridFilter(gridFilter(src, cols, rows, channels, radius, 'max'), cols, rows, channels, radius, 'min')

/** Estimates what the blank paper looks like everywhere, including under shadows. */
function estimateBackground(img: Raster): Background {
  const { width: w, height: h, data } = img
  const cell = Math.max(6, Math.round(Math.max(w, h) / 80))
  const cols = Math.ceil(w / cell)
  const rows = Math.ceil(h / cell)
  let rgb = new Float32Array(cols * rows * 3)
  const step = Math.max(1, Math.floor(cell / 10))
  const hist = new Uint32Array(256)

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x1 = Math.min(w, (c + 1) * cell)
      const y1 = Math.min(h, (r + 1) * cell)
      hist.fill(0)
      let count = 0
      for (let y = r * cell; y < y1; y += step) {
        for (let x = c * cell; x < x1; x += step) {
          const i = (y * w + x) * 4
          hist[(data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8]++
          count++
        }
      }
      // The brightest 30% of a cell is paper, even in a dense paragraph.
      let cut = 255
      for (let seen = hist[255]; cut > 0 && seen < count * 0.3; seen += hist[cut]) cut--
      let sr = 0
      let sg = 0
      let sb = 0
      let n = 0
      for (let y = r * cell; y < y1; y += step) {
        for (let x = c * cell; x < x1; x += step) {
          const i = (y * w + x) * 4
          if ((data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8 < cut) continue
          sr += data[i]
          sg += data[i + 1]
          sb += data[i + 2]
          n++
        }
      }
      const o = (r * cols + c) * 3
      rgb[o] = sr / n
      rgb[o + 1] = sg / n
      rgb[o + 2] = sb / n
    }
  }

  // Closing: fills in dark blocks (logos, thick headings) from the paper around them.
  const near = closing(rgb, cols, rows, 3, 4)
  // A wider closing also covers ID photos and color blocks, but it would miss small shadows.
  // So use it only where a cell can't be shaded paper: a different color, or far too dark.
  const wide = closing(rgb, cols, rows, 3, 14)
  let printed = new Float32Array(cols * rows)
  for (let i = 0; i < printed.length; i++) {
    const [r, g, b] = near.subarray(i * 3, i * 3 + 3)
    const [wr, wg, wb] = wide.subarray(i * 3, i * 3 + 3)
    const sum = r + g + b + 1
    const wideSum = wr + wg + wb + 1
    const colorShift = Math.abs(r / sum - wr / wideSum) + Math.abs(g / sum - wg / wideSum) + Math.abs(b / sum - wb / wideSum)
    printed[i] = Math.max(smoothstep(0.07, 0.14, colorShift), 1 - smoothstep(0.35, 0.5, sum / wideSum))
  }
  printed = closing(printed, cols, rows, 1, 3)
  for (let i = 0; i < printed.length; i++) {
    for (let ch = 0; ch < 3; ch++) {
      rgb[i * 3 + ch] = near[i * 3 + ch] * (1 - printed[i]) + wide[i * 3 + ch] * printed[i]
    }
  }
  rgb = gridFilter(rgb, cols, rows, 3, 1, 'mean')

  // Limits how far dark areas get lifted, so a dark photo is not bleached to white.
  for (let ch = 0; ch < 3; ch++) {
    const values: number[] = []
    for (let i = ch; i < rgb.length; i += 3) values.push(rgb[i])
    values.sort((a, b) => a - b)
    const floor = Math.max(24, values[Math.floor(values.length * 0.9)] * 0.3)
    for (let i = ch; i < rgb.length; i += 3) rgb[i] = Math.max(floor, rgb[i])
  }
  return { cols, rows, cell, rgb }
}

const smoothstep = (lo: number, hi: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

/** Tone curves, indexed by brightness relative to the paper (1024 = paper white). */
const toneCurve = (fn: (v: number) => number) => {
  const lut = new Uint8ClampedArray(2048)
  for (let i = 0; i < lut.length; i++) lut[i] = Math.round(255 * fn(i / 1024))
  return lut
}
const CLEAN = toneCurve((v) => Math.min(1, Math.max(0, (v - 0.1) / 0.82)) ** 1.15)
/** `weight` (-1..1) moves the line between ink and paper, which makes text thinner or thicker. */
const blackWhite = (weight: number) =>
  toneCurve((v) => smoothstep(0.6 + weight * 0.13, 0.84 + weight * 0.13, v))

function clean(img: Raster, mode: 'color' | 'gray' | 'bw', weight = 0): Raster {
  const { width: w, height: h, data } = img
  const bg = estimateBackground(img)
  const out = createRaster(w, h)
  const d = out.data
  const n = w * h

  // Divide by the paper: removes shadows and the color cast of the light in one go.
  const flat = new Uint16Array(n * 3)
  const lum = new Uint16Array(n)
  for (let y = 0; y < h; y++) {
    const gy = Math.min(bg.rows - 1, Math.max(0, (y + 0.5) / bg.cell - 0.5))
    const r0 = gy | 0
    const r1 = Math.min(bg.rows - 1, r0 + 1)
    const fy = gy - r0
    for (let x = 0; x < w; x++) {
      const gx = Math.min(bg.cols - 1, Math.max(0, (x + 0.5) / bg.cell - 0.5))
      const c0 = gx | 0
      const c1 = Math.min(bg.cols - 1, c0 + 1)
      const fx = gx - c0
      const i = y * w + x
      for (let ch = 0; ch < 3; ch++) {
        const top = bg.rgb[(r0 * bg.cols + c0) * 3 + ch] * (1 - fx) + bg.rgb[(r0 * bg.cols + c1) * 3 + ch] * fx
        const low = bg.rgb[(r1 * bg.cols + c0) * 3 + ch] * (1 - fx) + bg.rgb[(r1 * bg.cols + c1) * 3 + ch] * fx
        flat[i * 3 + ch] = Math.min(1535, (data[i * 4 + ch] * 1024) / (top * (1 - fy) + low * fy))
      }
      lum[i] = (flat[i * 3] * 77 + flat[i * 3 + 1] * 150 + flat[i * 3 + 2] * 29) >> 8
    }
  }

  const soft = boxBlur(lum, w, h, Math.max(1, Math.round(Math.max(w, h) / 1100)))
  const lut = mode === 'bw' ? blackWhite(weight) : CLEAN
  for (let i = 0; i < n; i++) {
    // Unsharp mask on brightness only, so colors get no fringes.
    const diff = lum[i] - soft[i]
    const sharpen = Math.abs(diff) < 16 ? 0 : diff * 0.7
    if (mode === 'color') {
      for (let ch = 0; ch < 3; ch++) {
        d[i * 4 + ch] = lut[Math.min(2047, Math.max(0, Math.round(flat[i * 3 + ch] + sharpen)))]
      }
    } else {
      const v = lut[Math.min(2047, Math.max(0, Math.round(lum[i] + sharpen)))]
      d[i * 4] = v
      d[i * 4 + 1] = v
      d[i * 4 + 2] = v
    }
    d[i * 4 + 3] = 255
  }
  return out
}

function boxBlur(src: Uint16Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  const size = 2 * r + 1
  for (let y = 0; y < h; y++) {
    const base = y * w
    let sum = 0
    for (let k = -r; k <= r; k++) sum += src[base + Math.min(w - 1, Math.max(0, k))]
    for (let x = 0; x < w; x++) {
      tmp[base + x] = sum / size
      sum += src[base + Math.min(w - 1, x + r + 1)] - src[base + Math.max(0, x - r)]
    }
  }
  const sums = new Float32Array(w)
  for (let k = -r; k <= r; k++) {
    const row = Math.min(h - 1, Math.max(0, k)) * w
    for (let x = 0; x < w; x++) sums[x] += tmp[row + x]
  }
  for (let y = 0; y < h; y++) {
    const add = Math.min(h - 1, y + r + 1) * w
    const sub = Math.max(0, y - r) * w
    for (let x = 0; x < w; x++) {
      out[y * w + x] = sums[x] / size
      sums[x] += tmp[add + x] - tmp[sub + x]
    }
  }
  return out
}

/**
 * For ID cards and photos: evens out the light and stretches the contrast, but treats
 * all three channels alike, so a colored background and skin tones stay what they are.
 */
function brighten(img: Raster): Raster {
  const { width: w, height: h, data } = img
  const n = w * h
  const { cols, rows, cell, rgb } = estimateBackground(img)
  let light = new Float32Array(cols * rows)
  for (let i = 0; i < light.length; i++) {
    light[i] = rgb[i * 3] * 0.3 + rgb[i * 3 + 1] * 0.586 + rgb[i * 3 + 2] * 0.114
  }
  // Only the slow change of light across the page, not the print on it.
  light = closing(light, cols, rows, 1, 14)
  light = gridFilter(gridFilter(light, cols, rows, 1, 7, 'mean'), cols, rows, 1, 7, 'mean')
  const reference = [...light].sort((a, b) => a - b)[Math.floor(light.length * 0.9)]

  const lum = new Uint16Array(n)
  const gains = new Float32Array(n)
  const hist = new Uint32Array(512)
  const brightest = new Uint32Array(512)
  for (let y = 0; y < h; y++) {
    const gy = Math.min(rows - 1, Math.max(0, (y + 0.5) / cell - 0.5))
    const r0 = gy | 0
    const r1 = Math.min(rows - 1, r0 + 1)
    for (let x = 0; x < w; x++) {
      const gx = Math.min(cols - 1, Math.max(0, (x + 0.5) / cell - 0.5))
      const c0 = gx | 0
      const c1 = Math.min(cols - 1, c0 + 1)
      const top = light[r0 * cols + c0] * (1 - gx + c0) + light[r0 * cols + c1] * (gx - c0)
      const low = light[r1 * cols + c0] * (1 - gx + c0) + light[r1 * cols + c1] * (gx - c0)
      const i = y * w + x
      const gain = Math.min(2, Math.max(0.85, reference / (top * (1 - gy + r0) + low * (gy - r0))))
      const v = ((data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) * gain) / 256
      gains[i] = gain
      lum[i] = Math.round(v)
      hist[Math.min(511, lum[i])]++
      const max = Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])
      brightest[Math.min(511, Math.round(max * gain))]++
    }
  }

  const percentile = (hist: Uint32Array, share: number) => {
    let seen = 0
    for (let v = 0; v < 512; v++) {
      seen += hist[v]
      if (seen >= n * share) return v
    }
    return 511
  }
  const black = Math.min(50, percentile(hist, 0.005))
  // Measured on the strongest channel: otherwise a light blue card would clip to cyan.
  const white = percentile(brightest, 0.92)
  const scale = Math.min(1.8, Math.max(1, (246 - 8) / Math.max(1, white - black)))

  const soft = boxBlur(lum, w, h, Math.max(1, Math.round(Math.max(w, h) / 1100)))
  const out = createRaster(w, h)
  for (let i = 0; i < n; i++) {
    const diff = lum[i] - soft[i]
    const sharpen = Math.abs(diff) < 3 ? 0 : diff * 0.4
    for (let ch = 0; ch < 3; ch++) {
      out.data[i * 4 + ch] = (data[i * 4 + ch] * gains[i] + sharpen - black) * scale + 8
    }
    out.data[i * 4 + 3] = 255
  }
  return out
}

/** True for the shape of ID cards, licenses and bank cards (ISO ID-1, 85.6 x 54 mm). */
export const isCardShape = (width: number, height: number): boolean => cardRatioError(width, height) < 0.035

/** How far the shape is from that of a card: 0.1 is 10% too long or too short. */
export function cardRatioError(width: number, height: number): number {
  const ratio = Math.max(width, height) / Math.min(width, height)
  return Math.abs(ratio / (85.6 / 53.98) - 1)
}
