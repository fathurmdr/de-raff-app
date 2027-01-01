import { expect, test } from 'vitest'
import { applyAtFullSize } from '../src/enhance/models/gcdrnet'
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
