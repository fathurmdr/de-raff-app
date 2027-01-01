import type { Point, Quad } from '../imaging/types'

const THRESHOLD = 0.2
const MIN_SCORE = 0.45
/** The network marks the core of each line. This grows it back to the full letters. */
const GROW = 1.4

/** Turns a map with the chance of text per pixel into one tilted box per line of text. */
export function findBoxes(map: Float32Array, width: number, height: number): Quad[] {
  const seen = new Uint8Array(width * height)
  const stack: number[] = []
  const boxes: Quad[] = []
  for (let start = 0; start < map.length; start++) {
    if (seen[start] || map[start] <= THRESHOLD) continue
    // The left and right end of each row are enough to find the outline.
    const rows = new Map<number, [number, number]>()
    let sum = 0
    let count = 0
    seen[start] = 1
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()!
      const x = i % width
      const y = (i - x) / width
      sum += map[i]
      count++
      const row = rows.get(y)
      if (!row) rows.set(y, [x, x])
      else if (x < row[0]) row[0] = x
      else if (x > row[1]) row[1] = x
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          const n = ny * width + nx
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[n] || map[n] <= THRESHOLD) continue
          seen[n] = 1
          stack.push(n)
        }
      }
    }
    if (count < 12 || sum / count < MIN_SCORE) continue
    const points: Point[] = []
    for (const [y, [x0, x1]] of rows) {
      points.push({ x: x0, y }, { x: x1 + 1, y }, { x: x0, y: y + 1 }, { x: x1 + 1, y: y + 1 })
    }
    const box = smallestBox(hull(points))
    if (box) boxes.push(box)
  }
  return boxes
}

function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (list: Point[]) => {
    const out: Point[] = []
    for (const p of list) {
      for (;;) {
        const b = out.at(-1)
        const a = out.at(-2)
        if (!a || !b || (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break
        out.pop()
      }
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

/** The smallest tilted rectangle around the outline. One of its sides lies on a side of the outline. */
function smallestBox(outline: Point[]): Quad | null {
  let best: { area: number; ux: number; uy: number; a0: number; a1: number; b0: number; b1: number } | null = null
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]
    const q = outline[(i + 1) % outline.length]
    const length = Math.hypot(q.x - p.x, q.y - p.y)
    if (!length) continue
    const ux = (q.x - p.x) / length
    const uy = (q.y - p.y) / length
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const r of outline) {
      const a = r.x * ux + r.y * uy
      const b = r.y * ux - r.x * uy
      a0 = Math.min(a0, a)
      a1 = Math.max(a1, a)
      b0 = Math.min(b0, b)
      b1 = Math.max(b1, b)
    }
    const area = (a1 - a0) * (b1 - b0)
    if (!best || area < best.area) best = { area, ux, uy, a0, a1, b0, b1 }
  }
  if (!best) return null
  let { ux, uy, a0, a1, b0, b1 } = best
  const grow = ((a1 - a0) * (b1 - b0) * GROW) / (2 * (a1 - a0 + b1 - b0))
  a0 -= grow
  a1 += grow
  b0 -= grow
  b1 += grow
  // Turn by quarters until the first side points right, so the corners start at the top left.
  while (ux < Math.SQRT1_2 - 1e-9) {
    ;[ux, uy, a0, a1, b0, b1] = [-uy, ux, b0, b1, -a1, -a0]
  }
  const at = (a: number, b: number): Point => ({ x: a * ux - b * uy, y: a * uy + b * ux })
  return [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)]
}
