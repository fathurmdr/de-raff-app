import { PDFDocument } from 'pdf-lib'
import { expect, test } from 'vitest'
import { buildPdf, fileName, layoutPage } from '../src/lib/pdf'

// Smallest valid JPEG: 1 x 1 pixel.
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
)

test('makes one PDF page per scan, in order', async () => {
  const result = new Blob([JPEG])
  const file = await buildPdf(
    'Kontrak',
    [
      { result, width: 1838, height: 2600 },
      { result, width: 2600, height: 1640 },
    ],
    'a4',
  )
  expect(file.name).toBe('Kontrak.pdf')
  const pdf = await PDFDocument.load(await file.arrayBuffer())
  expect(pdf.getTitle()).toBe('Kontrak')
  expect(pdf.getPages().map((p) => [p.getWidth() > p.getHeight()])).toEqual([[false], [true]])
})

test('A4 layout keeps proportions and centers the page', () => {
  const box = layoutPage(1000, 1000, 'a4')
  expect(box.width).toBeCloseTo(box.height)
  expect(box.width).toBeCloseTo(box.paper[0])
  expect(box.y).toBeCloseTo((box.paper[1] - box.height) / 2)
})

test('file names are safe on every system', () => {
  expect(fileName('Invoice 12/2026: final?')).toBe('Invoice 12-2026- final-.pdf')
  expect(fileName('  ')).toBe('Scan.pdf')
})
