import { describe, expect, test } from 'vitest'
import { detectDocument } from '../src/imaging/detect'
import { applyAdjust, NO_ADJUST } from '../src/imaging/adjust'
import { filters, isCardShape } from '../src/imaging/enhance'
import { distance, estimateAspect, isConvex, rotateRaster } from '../src/imaging/geometry'
import { createRaster, type Quad } from '../src/imaging/types'
import { warp } from '../src/imaging/warp'
import { photo } from './synthetic'

const quad = (...p: number[]): Quad =>
  [0, 2, 4, 6].map((i) => ({ x: p[i], y: p[i + 1] })) as Quad

describe('detectDocument', () => {
  const cases: [string, Quad, Parameters<typeof photo>[3]][] = [
    ['straight on', quad(50, 50, 250, 50, 250, 340, 50, 340), {}],
    ['at an angle', quad(80, 60, 230, 75, 265, 350, 35, 330), {}],
    ['rotated', quad(140, 50, 270, 140, 150, 340, 25, 245), {}],
    ['white paper on a light table', quad(60, 60, 240, 50, 250, 350, 45, 340), { table: 200, noise: 4 }],
    ['dark paper on a light table', quad(60, 60, 240, 50, 250, 350, 45, 340), { table: 230, paper: 110 }],
  ]
  test.each(cases)('finds the corners: %s', (_name, paper, options) => {
    const found = detectDocument(photo(300, 400, paper, options))
    expect(found).not.toBeNull()
    found!.forEach((p, i) => expect(distance(p, paper[i])).toBeLessThan(3))
  })

  test('follows the frame when the bottom of the page is cut off', () => {
    const found = detectDocument(photo(300, 400, quad(50, 60, 245, 50, 250, 500, 40, 500)))
    expect(found).not.toBeNull()
    expect(distance(found![0], { x: 50, y: 60 })).toBeLessThan(3)
    expect(found![2].y).toBeGreaterThan(395)
  })

  test('finds nothing on an empty table', () => {
    expect(detectDocument(photo(300, 400, null))).toBeNull()
  })
})

describe('geometry', () => {
  test('recovers A4 from a tilted photo', () => {
    // A4 seen by a camera with a focal length of 0.8 x the image height, tilted 35 and 15 degrees.
    const f = 0.8 * 4000
    const [ax, ay] = [(35 * Math.PI) / 180, (15 * Math.PI) / 180]
    const project = (x: number, y: number) => {
      const z1 = y * Math.sin(ax)
      const y1 = y * Math.cos(ax)
      const x2 = x * Math.cos(ay) + z1 * Math.sin(ay)
      const z2 = -x * Math.sin(ay) + z1 * Math.cos(ay) + 400
      return [1500 + (f * x2) / z2, 2000 + (f * y1) / z2]
    }
    const q = quad(
      ...project(-105, -148.5),
      ...project(105, -148.5),
      ...project(105, 148.5),
      ...project(-105, 148.5),
    )
    expect(estimateAspect(q, 3000, 4000)).toBeCloseTo(210 / 297, 2)
  })

  test('rotating turns the picture clockwise', () => {
    // 1 2 3
    // 4 5 6
    const img = createRaster(3, 2)
    for (let i = 0; i < 6; i++) img.data.fill(i + 1, i * 4, i * 4 + 4)
    const turned = (r: 0 | 90 | 180 | 270) => {
      const { width, height, data } = rotateRaster(img, r)
      return [width, height, ...data.filter((_, i) => i % 4 === 0)]
    }
    expect(turned(0)).toEqual([3, 2, 1, 2, 3, 4, 5, 6])
    expect(turned(90)).toEqual([2, 3, 4, 1, 5, 2, 6, 3])
    expect(turned(180)).toEqual([3, 2, 6, 5, 4, 3, 2, 1])
    expect(turned(270)).toEqual([2, 3, 3, 6, 2, 5, 1, 4])
  })

  test('rejects an outline that crosses itself', () => {
    expect(isConvex(quad(0, 0, 1, 1, 1, 0, 0, 1))).toBe(false)
  })
})

test('warp straightens: each corner color ends up in its own corner', () => {
  const q = quad(40, 20, 160, 40, 180, 180, 20, 160)
  const img = createRaster(200, 200)
  const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]]
  for (let y = 0; y < 200; y++) {
    for (let x = 0; x < 200; x++) {
      const nearest = q.map((p) => distance(p, { x, y })).reduce((b, d, i, a) => (d < a[b] ? i : b), 0)
      img.data.set([...colors[nearest], 255], (y * 200 + x) * 4)
    }
  }
  const out = warp(img, q, 1000)
  const at = (x: number, y: number) => [...out.data.slice((y * out.width + x) * 4, (y * out.width + x) * 4 + 3)]
  const [r, b] = [out.width - 4, out.height - 4]
  expect([at(3, 3), at(r, 3), at(r, b), at(3, b)]).toEqual(colors)
})

describe('filters', () => {
  /** A page that is half in shadow, with one dark letter on each side and a red stamp. */
  function page() {
    const img = createRaster(400, 400)
    for (let y = 0; y < 400; y++) {
      for (let x = 0; x < 400; x++) {
        const light = 1 - 0.5 * Math.min(1, Math.max(0, (x - 150) / 100))
        const letter = y >= 200 && y < 206 && ((x >= 50 && x < 56) || (x >= 350 && x < 356))
        const stamp = x >= 40 && x < 160 && y >= 260 && y < 380
        const rgb = letter ? [40, 40, 40] : stamp ? [170, 40, 40] : [230, 225, 210]
        img.data.set([rgb[0] * light, rgb[1] * light, rgb[2] * light, 255], (y * 400 + x) * 4)
      }
    }
    return img
  }

  test.each(['auto', 'gray', 'bw'] as const)('%s: white paper and dark text, also in the shadow', async (id) => {
    const out = await filters[id](page(), NO_ADJUST)
    const at = (x: number, y: number) => out.data[(y * 400 + x) * 4 + 1]
    for (const [x, y] of [[20, 20], [200, 100], [380, 380], [300, 200]]) expect(at(x, y)).toBeGreaterThan(245)
    for (const x of [53, 353]) expect(at(x, 203)).toBeLessThan(60)
  })

  test('auto keeps a large color block instead of bleaching it', async () => {
    const out = await filters.auto(page(), NO_ADJUST)
    const i = (320 * 400 + 100) * 4
    expect(out.data[i]).toBeGreaterThan(150)
    expect(out.data[i + 1]).toBeLessThan(90)
  })
})

/** One flat color, as RGB. */
function flat(rgb: number[], size = 200) {
  const img = createRaster(size, size)
  for (let i = 0; i < size * size; i++) img.data.set([...rgb, 255], i * 4)
  return img
}
const firstPixel = (img: { data: Uint8ClampedArray }) => [...img.data.slice(0, 3)]

test('color keeps a light blue card blue, and makes it brighter', () => {
  const [r, g, b] = firstPixel(filters.color(flat([140, 170, 190]), NO_ADJUST))
  expect(b).toBeGreaterThan(215)
  expect(b - r).toBeGreaterThan(40)
  expect(g).toBeLessThan(b)
})

test('recognizes the shape of an ID card, not of a page or a photo', () => {
  expect([isCardShape(1396, 876), isCardShape(540, 856)]).toEqual([true, true])
  expect([isCardShape(210, 297), isCardShape(3, 2), isCardShape(16, 9)]).toEqual([false, false, false])
})

describe('adjust', () => {
  const plain = flat([100, 120, 140])
  const filtered = flat([200, 220, 240])
  const adjust = (change: object) => firstPixel(applyAdjust(plain, filtered, { ...NO_ADJUST, ...change }, false))

  test('strength mixes the filter with the photo', () => {
    expect(adjust({ strength: 0 })).toEqual([100, 120, 140])
    expect(adjust({ strength: 0.5 })).toEqual([150, 170, 190])
  })
  test('brightness leaves pure white and black alone', () => {
    for (const v of [0, 255]) {
      const img = flat([v, v, v])
      expect(firstPixel(applyAdjust(img, img, { ...NO_ADJUST, brightness: 0.7 }, false))).toEqual([v, v, v])
    }
    expect(adjust({ brightness: 0.5 })[0]).toBeGreaterThan(200)
  })
  test('no saturation, or a gray filter, gives equal channels', () => {
    const mixed = applyAdjust(plain, flat([220, 220, 220]), { ...NO_ADJUST, strength: 0.5 }, true)
    for (const rgb of [adjust({ saturation: -1 }), firstPixel(mixed)]) {
      expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThanOrEqual(1)
    }
  })
  test('text weight makes black and white text thicker', () => {
    const page = flat([230, 230, 230])
    // A faint stroke, in between ink and paper.
    for (let y = 90; y < 96; y++) page.data.fill(165, (y * 200 + 90) * 4, (y * 200 + 110) * 4)
    const ink = (weight: number) => filters.bw(page, { ...NO_ADJUST, weight }).data[(93 * 200 + 100) * 4]
    expect(ink(1)).toBeLessThan(ink(0))
    expect(ink(0)).toBeLessThan(ink(-1))
  })
})
