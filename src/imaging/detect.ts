import { isConvex, orderQuad, quadArea } from './geometry'
import type { Point, Quad, Raster } from './types'

/**
 * Finds the sheet of paper in a photo.
 *
 * 1. Wipe out text with a morphological closing, so mostly the paper outline is left.
 * 2. Collect edge pixels and let them vote for straight lines (Hough transform).
 * 3. Try every four-line combination and keep the one whose sides really lie on edges.
 * 4. Refit the winning sides to sub-pixel accuracy.
 *
 * Works on a small copy of the photo (see DETECT_SIZE). Returns corners in pixels of
 * that copy, or null when nothing looks like a page.
 */
export const DETECT_SIZE = 400

interface Line {
  /** Direction of the normal. It points to the brighter side. */
  cos: number
  sin: number
  rho: number
  /** The edge of the photo itself, for pages that are partly out of frame. */
  border: boolean
}

interface EdgeMap {
  width: number
  height: number
  mag: Float32Array
  /** Unit gradient, kept only on edge pixels (0,0 elsewhere). */
  nx: Float32Array
  ny: Float32Array
}

const THETA_BINS = 180
const RHO_STEP = 2
const MAX_LINES = 24
const BORDER_SUPPORT = 0.5

export function detectDocument(img: Raster): Quad | null {
  const edges = findEdges(img)
  const lines = findLines(edges)
  return findBestQuad(edges, lines)
}

/** Running max (or min) along rows or columns. */
function extreme(src: Uint8Array, w: number, h: number, r: number, vertical: boolean, max: boolean) {
  const out = new Uint8Array(src.length)
  const len = vertical ? h : w
  const lanes = vertical ? w : h
  const step = vertical ? w : 1
  const laneStep = vertical ? 1 : w
  for (let lane = 0; lane < lanes; lane++) {
    const base = lane * laneStep
    for (let i = 0; i < len; i++) {
      const to = Math.min(len - 1, i + r)
      let v = src[base + Math.max(0, i - r) * step]
      for (let k = Math.max(0, i - r) + 1; k <= to; k++) {
        const c = src[base + k * step]
        if (max ? c > v : c < v) v = c
      }
      out[base + i * step] = v
    }
  }
  return out
}

function blur(src: Uint8Array, w: number, h: number): Float32Array {
  const tmp = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  const k = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let i = -2; i <= 2; i++) s += k[i + 2] * src[y * w + Math.min(w - 1, Math.max(0, x + i))]
      tmp[y * w + x] = s
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let i = -2; i <= 2; i++) s += k[i + 2] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]
      out[y * w + x] = s
    }
  }
  return out
}

function findEdges(img: Raster): EdgeMap {
  const { width: w, height: h, data } = img
  const n = w * h
  const mag = new Float32Array(n)
  const gxBest = new Float32Array(n)
  const gyBest = new Float32Array(n)
  const r = Math.max(2, Math.round(Math.max(w, h) / 90))

  for (let c = 0; c < 3; c++) {
    let plane = new Uint8Array(n)
    for (let i = 0; i < n; i++) plane[i] = data[i * 4 + c]
    plane = extreme(extreme(plane, w, h, r, false, true), w, h, r, true, true)
    plane = extreme(extreme(plane, w, h, r, false, false), w, h, r, true, false)
    const s = blur(plane, w, h)
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const gx =
          (s[i - w + 1] + 2 * s[i + 1] + s[i + w + 1] - s[i - w - 1] - 2 * s[i - 1] - s[i + w - 1]) / 8
        const gy =
          (s[i + w - 1] + 2 * s[i + w] + s[i + w + 1] - s[i - w - 1] - 2 * s[i - w] - s[i - w + 1]) / 8
        const m = Math.hypot(gx, gy)
        // Colored paper on a colored table may only stand out in one channel.
        if (m > mag[i]) {
          mag[i] = m
          gxBest[i] = gx
          gyBest[i] = gy
        }
      }
    }
  }

  const nx = new Float32Array(n)
  const ny = new Float32Array(n)
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x
      const m = mag[i]
      if (m < 1.3) continue
      const ux = gxBest[i] / m
      const uy = gyBest[i] / m
      // Keep only the ridge of each edge.
      const j = Math.round(uy) * w + Math.round(ux)
      if (mag[i + j] > m || mag[i - j] >= m) continue
      nx[i] = ux
      ny[i] = uy
    }
  }
  return { width: w, height: h, mag, nx, ny }
}

function findLines({ width: w, height: h, mag, nx, ny }: EdgeMap): Line[] {
  const diag = Math.hypot(w, h)
  const rhoBins = Math.ceil((2 * diag) / RHO_STEP) + 1
  const votes = new Float32Array(THETA_BINS * rhoBins)
  const cos = new Float32Array(THETA_BINS)
  const sin = new Float32Array(THETA_BINS)
  for (let t = 0; t < THETA_BINS; t++) {
    cos[t] = Math.cos((t * 2 * Math.PI) / THETA_BINS)
    sin[t] = Math.sin((t * 2 * Math.PI) / THETA_BINS)
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (nx[i] === 0 && ny[i] === 0) continue
      const center = Math.round((Math.atan2(ny[i], nx[i]) * THETA_BINS) / (2 * Math.PI))
      // A strong edge counts more, but must not drown out a faint paper outline.
      const weight = Math.sqrt(Math.min(mag[i], 16))
      for (let dt = -3; dt <= 3; dt++) {
        const t = (center + dt + THETA_BINS) % THETA_BINS
        const rho = Math.round((x * cos[t] + y * sin[t] + diag) / RHO_STEP)
        votes[t * rhoBins + rho] += weight
      }
    }
  }

  const minVotes = Math.min(w, h) * 0.2
  const peaks: { t: number; r: number; v: number }[] = []
  for (let t = 0; t < THETA_BINS; t++) {
    for (let r = 1; r < rhoBins - 1; r++) {
      const v = votes[t * rhoBins + r]
      if (v >= minVotes && v >= votes[t * rhoBins + r - 1] && v >= votes[t * rhoBins + r + 1]) {
        peaks.push({ t, r, v })
      }
    }
  }
  peaks.sort((a, b) => b.v - a.v)

  const kept: typeof peaks = []
  for (const p of peaks) {
    if (kept.length === MAX_LINES) break
    const duplicate = kept.some((k) => {
      const dt = Math.abs(k.t - p.t)
      return Math.min(dt, THETA_BINS - dt) <= 4 && Math.abs(k.r - p.r) <= 4
    })
    if (!duplicate) kept.push(p)
  }

  const lines: Line[] = kept.map(({ t, r }) => ({
    cos: cos[t],
    sin: sin[t],
    rho: r * RHO_STEP - diag,
    border: false,
  }))
  lines.push(
    { cos: 1, sin: 0, rho: 0, border: true },
    { cos: -1, sin: 0, rho: -(w - 1), border: true },
    { cos: 0, sin: 1, rho: 0, border: true },
    { cos: 0, sin: -1, rho: -(h - 1), border: true },
  )
  return lines
}

function intersect(a: Line, b: Line): Point | null {
  const det = a.cos * b.sin - a.sin * b.cos
  if (Math.abs(det) < 1e-6) return null
  return {
    x: (a.rho * b.sin - b.rho * a.sin) / det,
    y: (b.rho * a.cos - a.rho * b.cos) / det,
  }
}

/** Share of points between `from` and `to` (as fractions of a-b) that lie on a matching edge. */
function support(e: EdgeMap, a: Point, b: Point, from: number, to: number): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  const px = -dy / len
  const py = dx / len
  const steps = Math.max(6, Math.round((len * (to - from)) / 3))
  let hits = 0
  for (let s = 0; s <= steps; s++) {
    const t = from + ((to - from) * s) / steps
    const x = a.x + dx * t
    const y = a.y + dy * t
    for (let o = -2; o <= 2; o++) {
      const xi = Math.round(x + px * o)
      const yi = Math.round(y + py * o)
      if (xi < 0 || yi < 0 || xi >= e.width || yi >= e.height) continue
      const i = yi * e.width + xi
      if (Math.abs(e.nx[i] * px + e.ny[i] * py) > 0.93) {
        hits++
        break
      }
    }
  }
  return hits / (steps + 1)
}

function findBestQuad(e: EdgeMap, lines: Line[]): Quad | null {
  const { width: w, height: h } = e
  const imageArea = w * h
  const slack = Math.max(w, h) * 0.03

  const pairs: [Line, Line][] = []
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i]
      const b = lines[j]
      if (Math.abs(a.cos * b.cos + a.sin * b.sin) > 0.82) pairs.push([a, b])
    }
  }

  let best: { score: number; corners: Point[]; sides: Line[] } | null = null
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const [a1, a2] = pairs[i]
      const [b1, b2] = pairs[j]
      if (a1 === b1 || a1 === b2 || a2 === b1 || a2 === b2) continue
      if (Math.abs(a1.cos * b1.cos + a1.sin * b1.sin) > 0.7) continue
      const sides = [a1, b1, a2, b2]
      if (sides.filter((s) => s.border).length > 2) continue

      // corners[k] is where side k starts and side k-1 ends.
      const corners: Point[] = []
      for (let k = 0; k < 4; k++) {
        const p = intersect(sides[(k + 3) % 4], sides[k])
        if (!p || p.x < -slack || p.y < -slack || p.x > w - 1 + slack || p.y > h - 1 + slack) break
        corners.push(p)
      }
      if (corners.length < 4 || !isConvex(corners as Quad)) continue
      const area = quadArea(corners as Quad) / imageArea
      if (area < 0.08) continue

      const cx = (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4
      const cy = (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4
      let sum = 0
      let min = 1
      let inward = 0
      let overshoot = 0
      for (let k = 0; k < 4 && min > 0.3; k++) {
        const side = sides[k]
        const from = corners[k]
        const to = corners[(k + 1) % 4]
        const s = side.border ? BORDER_SUPPORT : support(e, from, to, 0.03, 0.97)
        sum += s
        min = Math.min(min, s)
        // Paper is usually brighter than what it lies on.
        if (cx * side.cos + cy * side.sin > side.rho) inward++
        // A paper edge stops at its corners. Table edges and floor tiles carry on.
        if (!side.border) {
          overshoot += support(e, from, to, -0.15, -0.04) + support(e, from, to, 1.04, 1.15)
        }
      }
      if (min <= 0.3) continue
      const fit = 0.55 * (sum / 4) + 0.45 * min
      if (fit < 0.5) continue
      const score = fit + 0.3 * Math.sqrt(area) + 0.03 * inward - 0.03 * overshoot
      if (!best || score > best.score) best = { score, corners, sides }
    }
  }
  if (!best) return null

  const { corners, sides } = best
  const refined = sides.map((side, k) =>
    side.border ? side : refine(e, side, corners[k], corners[(k + 1) % 4]),
  )
  const result: Point[] = []
  for (let k = 0; k < 4; k++) {
    const p = intersect(refined[(k + 3) % 4], refined[k]) ?? corners[k]
    result.push({ x: Math.min(w - 1, Math.max(0, p.x)), y: Math.min(h - 1, Math.max(0, p.y)) })
  }
  const quad = orderQuad(result)
  return isConvex(quad) ? quad : null
}

/** Least squares fit of the line to the strongest gradient close to it. */
function refine(e: EdgeMap, line: Line, a: Point, b: Point): Line {
  const { width: w, height: h, mag } = e
  const at = (x: number, y: number) => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) return 0
    const fx = x - x0
    const fy = y - y0
    const i = y0 * w + x0
    return (
      (mag[i] * (1 - fx) + mag[i + 1] * fx) * (1 - fy) + (mag[i + w] * (1 - fx) + mag[i + w + 1] * fx) * fy
    )
  }

  let current = line
  for (const reach of [4, 2]) {
    // Measured as offsets along the normal, which keeps the fit well conditioned.
    const ts: number[] = []
    const os: number[] = []
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    const tx = -current.sin
    const ty = current.cos
    const ox = current.cos * current.rho
    const oy = current.sin * current.rho
    const ta = (a.x - ox) * tx + (a.y - oy) * ty
    const tb = (b.x - ox) * tx + (b.y - oy) * ty
    const steps = Math.max(12, Math.round(len / 2))
    for (let s = 0; s <= steps; s++) {
      const t = ta + (tb - ta) * (0.05 + (0.9 * s) / steps)
      let bestO = 0
      let bestM = 1.3
      for (let o = -reach; o <= reach; o += 0.5) {
        const m = at(ox + tx * t + current.cos * o, oy + ty * t + current.sin * o)
        if (m > bestM) {
          bestM = m
          bestO = o
        }
      }
      if (bestM > 1.3 && Math.abs(bestO) < reach) {
        ts.push(t)
        os.push(bestO)
      }
    }
    if (ts.length < 8) return current

    // Drop outliers such as a thumb or a curled corner before fitting.
    const median = [...os].sort((p, q) => p - q)[os.length >> 1]
    let n = 0
    let st = 0
    let so = 0
    let stt = 0
    let sto = 0
    for (let i = 0; i < ts.length; i++) {
      if (Math.abs(os[i] - median) > reach * 0.75) continue
      n++
      st += ts[i]
      so += os[i]
      stt += ts[i] * ts[i]
      sto += ts[i] * os[i]
    }
    const det = n * stt - st * st
    if (n < 8 || det < 1e-6) return current
    const slope = (n * sto - st * so) / det
    const offset = (so - slope * st) / n
    // New line: point (offset on the normal) + t * (tangent + slope * normal).
    const norm = Math.hypot(1, slope)
    const cos = (current.cos - slope * tx) / norm
    const sin = (current.sin - slope * ty) / norm
    const px = ox + current.cos * offset
    const py = oy + current.sin * offset
    current = { cos, sin, rho: px * cos + py * sin, border: false }
  }
  return current
}
