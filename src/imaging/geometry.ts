import { createRaster, type Point, type Quad, type Raster, type Rotation } from './types'

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export function scaleQuad(quad: Quad, sx: number, sy: number): Quad {
  return quad.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad
}

export function quadArea(q: Quad): number {
  let sum = 0
  for (let i = 0; i < 4; i++) {
    const a = q[i]
    const b = q[(i + 1) % 4]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2
}

/** True when the corners form a convex shape, so the page can be straightened. */
export function isConvex(q: Quad): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const a = q[i]
    const b = q[(i + 1) % 4]
    const c = q[(i + 2) % 4]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(cross) < 1e-9) return false
    if (sign === 0) sign = Math.sign(cross)
    else if (Math.sign(cross) !== sign) return false
  }
  return true
}

/** Puts four corners in clockwise order, starting at the top left. */
export function orderQuad(points: Point[]): Quad {
  const cx = points.reduce((s, p) => s + p.x, 0) / 4
  const cy = points.reduce((s, p) => s + p.y, 0) / 4
  const sorted = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  )
  let start = 0
  for (let i = 1; i < 4; i++) {
    if (sorted[i].x + sorted[i].y < sorted[start].x + sorted[start].y) start = i
  }
  return [0, 1, 2, 3].map((i) => sorted[(start + i) % 4]) as Quad
}

/** Turns a picture clockwise. */
export function rotateRaster(img: Raster, rotation: Rotation): Raster {
  if (rotation === 0) return img
  const { width: w, height: h } = img
  const out = rotation === 180 ? createRaster(w, h) : createRaster(h, w)
  const from = new Uint32Array(img.data.buffer, img.data.byteOffset, w * h)
  const to = new Uint32Array(out.data.buffer)
  // Where the first pixel lands, and how far apart its neighbors to the right and below land.
  const [start, right, down] = { 90: [h - 1, h, -1], 180: [w * h - 1, -1, -w], 270: [(w - 1) * h, -h, 1] }[rotation]
  for (let y = 0; y < h; y++) {
    for (let x = 0, t = start + y * down; x < w; x++, t += right) to[t] = from[y * w + x]
  }
  return out
}

/**
 * Homography that maps the unit square to the quad, as
 * x = (a*u + b*v + c) / (g*u + h*v + 1), y = (d*u + e*v + f) / (g*u + h*v + 1).
 */
export function unitSquareToQuad(q: Quad) {
  const [p0, p1, p2, p3] = q
  const dx1 = p1.x - p2.x
  const dx2 = p3.x - p2.x
  const dx3 = p0.x - p1.x + p2.x - p3.x
  const dy1 = p1.y - p2.y
  const dy2 = p3.y - p2.y
  const dy3 = p0.y - p1.y + p2.y - p3.y
  const det = dx1 * dy2 - dx2 * dy1
  const g = (dx3 * dy2 - dx2 * dy3) / det
  const h = (dx1 * dy3 - dx3 * dy1) / det
  return {
    a: p1.x - p0.x + g * p1.x,
    b: p3.x - p0.x + h * p3.x,
    c: p0.x,
    d: p1.y - p0.y + g * p1.y,
    e: p3.y - p0.y + h * p3.y,
    f: p0.y,
    g,
    h,
  }
}

/** Focal length of a typical phone main camera, as a fraction of the longer image side. */
const TYPICAL_FOCAL = 0.8
const A4 = Math.SQRT2

/**
 * Width / height of the real sheet. Side lengths alone are wrong for a photo taken
 * at an angle, because the far edge looks shorter. Undoing that needs the focal length.
 * It is recovered from the perspective itself when the sheet is tilted both ways
 * (Zhang & He, "Whiteboard scanning and image enhancement"). Otherwise that is
 * unstable, so a typical phone camera is assumed.
 */
export function estimateAspect(q: Quad, imageWidth: number, imageHeight: number): number {
  const size = Math.max(imageWidth, imageHeight)
  const { a, b, d, e, g, h } = unitSquareToQuad(q)
  // Columns of the homography, with the optical center moved to the origin.
  const ax = a - (imageWidth / 2) * g
  const ay = d - (imageHeight / 2) * g
  const bx = b - (imageWidth / 2) * h
  const by = e - (imageHeight / 2) * h

  let f = TYPICAL_FOCAL * size
  if (Math.min(Math.abs(g), Math.abs(h)) > 0.08) {
    const solved = Math.sqrt(-(ax * bx + ay * by) / (g * h))
    if (solved > size * 0.5 && solved < size * 2.5) f = solved
  }
  const aspect = Math.sqrt((ax * ax + ay * ay + (f * g) ** 2) / (bx * bx + by * by + (f * h) ** 2))

  // Most pages are A4, so a near miss is measurement error.
  if (Math.abs(aspect * A4 - 1) < 0.06) return 1 / A4
  if (Math.abs(aspect / A4 - 1) < 0.06) return A4
  return aspect
}
