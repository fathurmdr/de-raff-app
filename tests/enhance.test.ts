import { expect, test } from 'vitest'
import { applyAtFullSize } from '../src/enhance/models/gcdrnet'
import { keepCardColors } from '../src/enhance/colors'
import { createRaster } from '../src/imaging/types'

test('puts the model output back at full size, in the right color order, with sharp text', () => {
  // A reddish page with a 1 px dark line. At half size the line has faded into its neighbors.
  const page = createRaster(8, 8)
  const small = createRaster(4, 4)
  for (let i = 0; i < 64; i++) page.data.set(i % 8 === 4 ? [40, 40, 40, 255] : [160, 120, 120, 255], i * 4)
  for (let i = 0; i < 16; i++) small.data.set(i % 4 === 2 ? [100, 80, 80, 255] : [160, 120, 120, 255], i * 4)
  // The model made the page white with a red tint. Its planes are blue, green, red.
  const clean = new Float32Array(4 * 4 * 3).fill(0.8)
  clean.fill(1, 32)
  for (let i = 0; i < 16; i++) if (i % 4 === 2) for (let c = 0; c < 3; c++) clean[c * 16 + i] = 0.5

  const out = applyAtFullSize(page, small, clean, 4, 4)
  const at = (x: number) => [...out.data.slice((3 * 8 + x) * 4, (3 * 8 + x) * 4 + 3)]
  expect(at(0)).toEqual([255, 204, 204])
  expect(at(4)[0]).toBeLessThan(90)
  expect(at(6)[0]).toBeGreaterThan(200)
})

test('keeps the model from making colors garish', () => {
  // Skin in the photo, and the far too orange version of it that the model returned.
  const page = createRaster(1, 1)
  page.data.set([200, 140, 110, 255])
  const out = applyAtFullSize(page, page, new Float32Array([0.1, 0.4, 1]), 1, 1)
  const [r, g, b] = out.data
  expect((r - b) / r).toBeLessThan(0.55)
  expect(r).toBeGreaterThan(g)
  expect(g).toBeGreaterThan(b)
})

/** A page with a background per column, some ink, and what a model makes of it: white with the same ink. */
function printed(width: number, height: number, paper: (x: number) => number[]) {
  const page = createRaster(width, height)
  const cleaned = createRaster(width, height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ink = y % 20 < 3 && x % 7 < 3
      page.data.set([...(ink ? [40, 40, 42] : paper(x)), 255], (y * width + x) * 4)
      cleaned.data.set(ink ? [20, 20, 20, 255] : [255, 255, 255, 255], (y * width + x) * 4)
    }
  }
  return { page, cleaned }
}
const pixel = (r: { width: number; data: Uint8ClampedArray }, x: number, y: number) =>
  [...r.data.slice((y * r.width + x) * 4, (y * r.width + x) * 4 + 3)]

test('keeps the background color of an ID card, and its dark text', () => {
  const { page, cleaned } = printed(856, 540, (x) => (x < 428 ? [150, 185, 200] : [185, 186, 188]))
  const out = keepCardColors(page, cleaned)
  const [r, , b] = pixel(out, 200, 10)
  expect(b - r).toBeGreaterThan(30)
  expect(b).toBeGreaterThan(210)
  expect(Math.max(...pixel(out, 7, 1))).toBeLessThan(60)
})

test('leaves white paper white, whatever the light and the shape', () => {
  for (const [w, h] of [[595, 842], [540, 856]]) {
    // Warm light from one side.
    const { page, cleaned } = printed(w, h, (x) => [200, 192, 176 + (8 * x) / w])
    expect(pixel(keepCardColors(page, cleaned), 200, 10)).toEqual([255, 255, 255])
  }
})
