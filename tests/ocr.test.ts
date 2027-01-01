import { expect, test } from 'vitest'
import type { Quad } from '../src/imaging/types'
import { findBoxes } from '../src/ocr/boxes'
import { splitWords } from '../src/ocr/models/ppocrv6-tiny/engine'
import { toRows, toText } from '../src/ocr/layout'

/** A map with filled bars, each given as center, size and tilt in degrees. */
function mapWith(bars: { x: number; y: number; w: number; h: number; tilt: number; chance?: number }[]) {
  const map = new Float32Array(200 * 200)
  for (const { x, y, w, h, tilt, chance = 0.9 } of bars) {
    const a = (tilt * Math.PI) / 180
    for (let py = 0; py < 200; py++) {
      for (let px = 0; px < 200; px++) {
        const u = (px - x) * Math.cos(a) + (py - y) * Math.sin(a)
        const v = (py - y) * Math.cos(a) - (px - x) * Math.sin(a)
        if (Math.abs(u) <= w / 2 && Math.abs(v) <= h / 2) map[py * 200 + px] = chance
      }
    }
  }
  return map
}

test.each([-30, -8, 0, 12, 40])('boxes a line tilted by %i degrees, starting top left', (tilt) => {
  const [box, ...rest] = findBoxes(mapWith([{ x: 100, y: 100, w: 100, h: 10, tilt }]), 200, 200)
  expect(rest).toHaveLength(0)
  const [tl, tr, , bl] = box
  const angle = (Math.atan2(tr.y - tl.y, tr.x - tl.x) * 180) / Math.PI
  expect(Math.abs(angle - tilt)).toBeLessThan(4)
  expect(Math.hypot(tr.x - tl.x, tr.y - tl.y)).toBeGreaterThan(100)
  // `bl` is below `tl`, seen along the line.
  expect(bl.y).toBeGreaterThan(tl.y)
})

test('ignores specks and weak guesses', () => {
  const map = mapWith([
    { x: 50, y: 50, w: 2, h: 2, tilt: 0 },
    { x: 100, y: 100, w: 80, h: 10, tilt: 0, chance: 0.3 },
  ])
  expect(findBoxes(map, 200, 200)).toEqual([])
})

/** A 20 high piece of text at x, y on a page tilted by `tilt` degrees. */
function piece(text: string, x: number, y: number, tilt: number) {
  const a = (tilt * Math.PI) / 180
  const turn = (px: number, py: number) => ({ x: px * Math.cos(a) - py * Math.sin(a), y: px * Math.sin(a) + py * Math.cos(a) })
  const quad: Quad = [turn(x, y), turn(x + 100, y), turn(x + 100, y + 20), turn(x, y + 20)]
  return { text, quad }
}

test.each([-10, 0, 10])('reading order on a page tilted by %i degrees', (tilt) => {
  const lines = [
    piece('165.750', 400, 90, tilt),
    piece('Beras', 0, 24, tilt),
    piece('TOTAL', 0, 91, tilt),
    piece('TOKO', 0, 0, tilt),
    piece('72.500', 400, 25, tilt),
  ]
  const rows = toRows(lines)
  expect(toText(rows)).toBe('TOKO\nBeras 72.500\n\nTOTAL 165.750')
  expect(toText(rows, (p) => p.text !== 'TOKO' && p.text !== 'TOTAL')).toBe('Beras 72.500\n\n165.750')
  expect(toText(rows, (p) => p.text === 'TOKO' || p.text === 'TOTAL')).toBe('TOKO\nTOTAL')
})

test('splits a line into words that cover it', () => {
  const seen = [...'ab cde'].map((letter, i) => ({ letter, at: (i + 0.5) / 6 }))
  const words = splitWords(seen, [{ x: 0, y: 0 }, { x: 60, y: 6 }, { x: 60, y: 16 }, { x: 0, y: 10 }])
  expect(words.map((w) => w.text)).toEqual(['ab', 'cde'])
  expect(words[0].quad[1]).toEqual({ x: 25, y: 2.5 })
  expect(words[1].quad[3]).toEqual({ x: 25, y: 12.5 })
  expect(words[1].quad[1]).toEqual({ x: 60, y: 6 })
})
