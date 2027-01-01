import { createRaster, type Quad, type Raster } from '../src/imaging/types'

/** Small repeatable random generator, so a test never fails by chance. */
export function random(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const inside = (q: Quad, x: number, y: number) =>
  q.every((a, i) => {
    const b = q[(i + 1) % 4]
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0
  })

/** A sheet of paper with text lines on a table, with sensor noise and a shadow. */
export function photo(
  width: number,
  height: number,
  paper: Quad | null,
  options: { table?: number; paper?: number; noise?: number; shadow?: number } = {},
): Raster {
  const { table = 90, paper: white = 225, noise = 8, shadow = 0.4 } = options
  const rnd = random(7)
  const img = createRaster(width, height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const on = paper !== null && inside(paper, x, y)
      const text = on && y % 9 < 3 && x % 7 < 5 && inside(shrink(paper, 0.8), x, y)
      const light = 1 - (shadow * x) / width
      const v = (text ? 50 : on ? white : table) * light + (rnd() - 0.5) * noise
      img.data.set([v, v, v, 255], (y * width + x) * 4)
    }
  }
  return img
}

function shrink(q: Quad, by: number): Quad {
  const cx = q.reduce((s, p) => s + p.x, 0) / 4
  const cy = q.reduce((s, p) => s + p.y, 0) / 4
  return q.map((p) => ({ x: cx + (p.x - cx) * by, y: cy + (p.y - cy) * by })) as Quad
}
