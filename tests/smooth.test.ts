import { expect, test } from 'vitest'
import { looksRight, restoreDetail, runTiles } from '../src/enhance/models/scunet/tiles'
import { createRaster } from '../src/imaging/types'

test('cuts a page in tiles and puts it back in place', async () => {
  const page = createRaster(500, 270)
  for (let i = 0; i < 500 * 270; i++) page.data.set([i % 251, (i * 7) % 253, (i * 13) % 255, 255], i * 4)
  const steps: number[] = []
  const out = await runTiles(page, async (planes) => planes, (f) => steps.push(f))
  expect(out.data).toEqual(page.data)
  expect(steps).toHaveLength(6)
  expect(steps.at(-1)).toBe(1)
})

test('puts text back at full size, but not the grain', () => {
  const page = createRaster(40, 40)
  const small = createRaster(20, 20)
  const clean = createRaster(20, 20)
  // Gray paper with grain of +-5, and a 1 px dark line that faded in the small copy.
  for (let i = 0; i < 1600; i++) {
    const v = i % 40 === 20 ? 30 : 200 + (i % 2 ? 5 : -5)
    page.data.set([v, v, v, 255], i * 4)
  }
  for (let i = 0; i < 400; i++) {
    const v = i % 20 === 10 ? 115 : 200
    small.data.set([v, v, v, 255], i * 4)
    clean.data.set([v, v, v, 255], i * 4)
  }
  const out = restoreDetail(page, small, clean)
  const at = (x: number) => out.data[(10 * 40 + x) * 4]
  expect(at(20)).toBeLessThan(45)
  for (const x of [2, 3, 30, 31]) expect(Math.abs(at(x) - 200)).toBeLessThanOrEqual(1)
})

test('recognizes a broken result of a GPU', () => {
  const before = new Float32Array(300).fill(0.7)
  expect(looksRight(before, before.map((v) => v + 0.02))).toBe(true)
  expect(looksRight(before, new Float32Array(300))).toBe(false)
  expect(looksRight(before, before.map((v, i) => (i === 7 ? NaN : v)))).toBe(false)
})
