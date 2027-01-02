import { describe, expect, it } from 'vitest'
import { fullAdjust, NO_ADJUST } from '../src/imaging/adjust'
import { mix, sharpenText } from '../src/imaging/sharpen'
import { createRaster } from '../src/imaging/types'

/** A blue card with faint lines, soft strokes of text and a dark portrait. Taller than one strip. */
function card() {
  const page = createRaster(1400, 880)
  for (let y = 0; y < page.height; y++) {
    for (let x = 0; x < page.width; x++) {
      let light = y % 8 < 2 ? 0.94 : 1
      const fromStroke = Math.abs((x % 60) - 30)
      if (x > 100 && x < 700 && y % 100 > 40 && y % 100 < 70) light *= Math.min(1, 0.35 + fromStroke * 0.13)
      if (x > 1000 && x < 1300 && y > 200 && y < 600) light = 0.3
      page.data.set([150 * light, 190 * light, 230 * light, 255], (y * page.width + x) * 4)
    }
  }
  return page
}

describe('sharpenText', () => {
  const page = card()
  const sharp = sharpenText(page)
  const at = (r: typeof page, x: number, y: number) => [...r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 3)]

  it('darkens strokes of text', () => {
    expect(at(sharp, 330, 455)[1]).toBeLessThan(at(page, 330, 455)[1] - 10)
  })

  it('leaves the empty card and the portrait as they are', () => {
    for (const [x, y] of [[850, 300], [850, 700], [1150, 400], [1150, 401]]) {
      at(sharp, x, y).forEach((v, c) => expect(Math.abs(v - at(page, x, y)[c])).toBeLessThan(12))
    }
  })

  it('joins its strips without a seam', () => {
    // The picture repeats every 200 rows, so rows at a join must equal rows in the middle of a strip.
    for (let x = 110; x < 690; x += 7) {
      for (const d of [-60, -52, -45, -1, 0, 1]) {
        at(sharp, x, 400 + d).forEach((v, c) => expect(Math.abs(v - at(sharp, x, 200 + d)[c])).toBeLessThan(2))
      }
    }
  })

  it('mixes by the amount', () => {
    expect(mix(page, sharp, 1)).toBe(sharp)
    const half = at(mix(page, sharp, 0.5), 330, 455)[1]
    expect(Math.abs(half - (at(page, 330, 455)[1] + at(sharp, 330, 455)[1]) / 2)).toBeLessThan(1)
  })
})

it('darkens thin and blurred letters on paper evenly', () => {
  // Strokes just above and just below what counts as clearly dark on a card.
  const page = createRaster(700, 990)
  page.data.fill(255)
  const shades = [135, 145, 155, 165]
  shades.forEach((shade, i) => {
    for (let y = 100; y < 900; y++) {
      for (let x = 100 + i * 9; x < 104 + i * 9; x++) page.data.set([shade, shade, shade], (y * page.width + x) * 4)
    }
  })
  const sharp = sharpenText(page)
  const after = shades.map((_, i) => sharp.data[(500 * page.width + 101 + i * 9) * 4])
  after.forEach((v, i) => expect(v).toBeLessThan(shades[i] - 15))
  for (let i = 1; i < after.length; i++) expect(after[i] - after[i - 1]).toBeLessThan(35)
})

it('pages saved before sharpness existed still open', () => {
  const { sharpness: _, ...old } = { ...NO_ADJUST, contrast: 0.2 }
  expect(fullAdjust(old)).toEqual({ ...NO_ADJUST, contrast: 0.2 })
})
