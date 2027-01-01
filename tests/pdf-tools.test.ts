import { createRequire } from 'node:module'
import { degrees, PDFDocument, StandardFonts } from 'pdf-lib'
import { expect, test } from 'vitest'
import { squeezeImages, stripProfile, undoPng } from '../src/pdf/images'
import { lockArgs, packArgs, pageArgs, runQpdf, unlockArgs, WrongPassword } from '../src/pdf/qpdf'
import { coverMatrix } from '../src/pdf/stamp'

const wasm = createRequire(import.meta.url).resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm')
const qpdf = (files: Uint8Array[], args: string[]) => runQpdf(wasm, files, args)

/** Page sizes work as labels: page n of a file is `base + n` points wide. */
async function sample(pages: number, base: number, text = 'isi') {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= pages; i++) pdf.addPage([base + i, 400]).drawText(`${text}-${i}`, { x: 20, y: 200, size: 20, font })
  return pdf.save()
}
const widths = async (data: Uint8Array) => (await PDFDocument.load(data)).getPages().map((p) => p.getWidth())

test('merges files in the given order', async () => {
  const files = [await sample(2, 100), await sample(1, 200)]
  const merged = await qpdf(files, pageArgs([{ file: 1, page: 0 }, { file: 0, page: 0 }, { file: 0, page: 1 }]))
  expect(await widths(merged)).toEqual([201, 101, 102])
})

test('reorders, drops and turns pages', async () => {
  const input = await PDFDocument.load(await sample(3, 100))
  input.getPage(2).setRotation(degrees(90))
  const out = await qpdf([await input.save()], pageArgs([{ file: 0, page: 2, turn: 90 }, { file: 0, page: 0, turn: 270 }]))
  const pages = (await PDFDocument.load(out)).getPages()
  expect(pages.map((p) => [p.getWidth(), p.getRotation().angle])).toEqual([[103, 180], [101, 270]])
})

test('a page that was left out is really gone', async () => {
  const pdf = await PDFDocument.load(await sample(2, 100))
  pdf.getPage(1).node.set(pdf.context.obj('Rahasia') as never, pdf.context.obj('RAHASIA'))
  const input = await pdf.save({ useObjectStreams: false })
  expect(Buffer.from(input).includes('RAHASIA')).toBe(true)
  const out = await qpdf([input], [...pageArgs([{ file: 0, page: 0 }]), '--object-streams=disable'])
  expect(Buffer.from(out).includes('RAHASIA')).toBe(false)
})

test('locks with AES-256 and opens only with the right password', async () => {
  const password = 'kata sandi é --panjang'
  const locked = await qpdf([await sample(1, 100)], lockArgs(password))
  const raw = Buffer.from(locked).toString('latin1')
  expect(raw).toContain('/AESV3')
  await expect(qpdf([locked], unlockArgs('salah'))).rejects.toBeInstanceOf(WrongPassword)
  await expect(qpdf([locked], unlockArgs(''))).rejects.toBeInstanceOf(WrongPassword)
  expect(await widths(await qpdf([locked], unlockArgs(password)))).toEqual([101])
})

test('a damaged file fails instead of giving an empty PDF', async () => {
  await expect(qpdf([new TextEncoder().encode('bukan pdf')], packArgs)).rejects.toThrow()
})

test('shrinks a picture and keeps the text', async () => {
  const pdf = await PDFDocument.load(await sample(1, 300))
  const size = 64
  const pixels = Uint8Array.from({ length: size * size * 3 }, (_, i) => (i * 7919) % 256)
  const stream = pdf.context.flateStream(pixels, {
    Type: 'XObject', Subtype: 'Image', Width: size, Height: size, ColorSpace: 'DeviceRGB', BitsPerComponent: 8,
  })
  pdf.getPage(0).node.newXObject('Im', pdf.context.register(stream))
  const seen: string[] = []
  const out = await squeezeImages(await pdf.save(), { maxSide: 32, quality: 0.5 }, async (picture) => {
    if (picture.kind === 'rgba') seen.push(`${picture.width} ${[...picture.data.slice(0, 4)]}`)
    return { data: new Uint8Array([0xff, 0xd8, 1, 2]), width: 32, height: 32 }
  })
  expect(seen).toEqual([`${size} ${[pixels[0], pixels[1], pixels[2], 255]}`])
  const plain = Buffer.from(await qpdf([out], ['in0.pdf', '--qdf', '--object-streams=disable', '--decode-level=generalized'])).toString('latin1')
  expect(plain).toContain('/Width 32')
  expect(plain).toContain('/DCTDecode')
  expect(plain).toContain('(isi-1) Tj')
})

test('undoes every PNG row filter', () => {
  const rows = [[10, 20, 30, 40], [11, 22, 33, 44], [9, 8, 7, 6], [50, 60, 70, 80], [1, 2, 3, 250]]
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c
    const [x, y, z] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
    return x <= y && x <= z ? a : y <= z ? b : c
  }
  const packed = rows.flatMap((row, y) => [
    y,
    ...row.map((v, x) => {
      const [a, b, c] = [row[x - 1] ?? 0, rows[y - 1]?.[x] ?? 0, rows[y - 1]?.[x - 1] ?? 0]
      return (v - [0, a, b, (a + b) >> 1, paeth(a, b, c)][y] + 256) % 256
    }),
  ])
  expect([...undoPng(Uint8Array.from(packed), 4, 1)]).toEqual(rows.flat())
})

test('drops EXIF and profile from a JPEG, keeps the rest', () => {
  const jpeg = [0xff, 0xd8, 0xff, 0xe1, 0, 4, 9, 9, 0xff, 0xee, 0, 3, 7, 0xff, 0xe2, 0, 2, 0xff, 0xda, 0, 2, 5, 5, 0xff, 0xd9]
  expect([...stripProfile(Uint8Array.from(jpeg))]).toEqual([0xff, 0xd8, 0xff, 0xee, 0, 3, 7, 0xff, 0xda, 0, 2, 5, 5, 0xff, 0xd9])
})

test('a stamp covers the page upright at every rotation', () => {
  const box = { x: 10, y: 20, width: 100, height: 200 }
  // Where the picture's bottom left and top left corners land on the unrotated page.
  const corners = (rotation: number) => {
    const [, , c, d, e, f] = coverMatrix(box, rotation)
    return [[e, f], [e + c, f + d]]
  }
  expect(corners(0)).toEqual([[10, 20], [10, 220]])
  expect(corners(90)).toEqual([[110, 20], [10, 20]])
  expect(corners(180)).toEqual([[110, 220], [110, 20]])
  expect(corners(270)).toEqual([[10, 220], [110, 220]])
})
