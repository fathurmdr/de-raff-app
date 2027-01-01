import { readFileSync } from 'node:fs'
import { prepareZXingModule, readBarcodes, writeBarcode } from 'zxing-wasm/full'
import { beforeAll, expect, test } from 'vitest'
import { createConfirm, FORMATS, isQr, toCode } from '../src/qr/formats'
import { parseQr } from '../src/qr/parse'

test('links show the site that really opens', () => {
  expect(parseQr('https://example.com/a?b=1')).toMatchObject({ kind: 'link', host: 'example.com' })
  expect(parseQr('https://bank.co.id@evil.example/login')).toMatchObject({ kind: 'link', host: 'evil.example' })
})

test('unknown or unsafe link types stay plain text', () => {
  for (const text of ['javascript:alert(1)', 'data:text/html,x', 'intent://x', 'Catatan: beli kopi', '']) {
    expect(parseQr(text)).toEqual({ kind: 'text' })
  }
})

test('phone and mail', () => {
  expect(parseQr('tel:+62211234567')).toMatchObject({ kind: 'contact', label: '+62211234567' })
  expect(parseQr('mailto:halo@example.com')).toMatchObject({ kind: 'contact', label: 'halo@example.com' })
})

test('Wi-Fi, with escaped characters and in any order', () => {
  expect(parseQr('WIFI:T:WPA;S:Kopi\\;Kita;P:a\\\\b\\:c;;')).toEqual({ kind: 'wifi', name: 'Kopi;Kita', password: 'a\\b:c' })
  expect(parseQr('WIFI:S:Tamu;T:nopass;;')).toEqual({ kind: 'wifi', name: 'Tamu', password: '' })
})

const tag = (id: string, value: string) => id + String(value.length).padStart(2, '0') + value
const qris = [
  tag('00', '01'), tag('01', '12'), tag('51', tag('00', 'ID.CO.QRIS.WWW')), tag('53', '360'), tag('54', '25000'),
  tag('58', 'ID'), tag('59', 'WARUNG CONTOH'), tag('60', 'JAKARTA'), tag('63', 'ABCD'),
].join('')

test('QRIS shows who gets paid', () => {
  expect(parseQr(qris)).toEqual({ kind: 'payment', merchant: 'WARUNG CONTOH', city: 'JAKARTA', amount: '25000', qris: true })
  expect(parseQr('000201 bukan pembayaran')).toEqual({ kind: 'text' })
})

beforeAll(() => {
  const wasm = readFileSync(new URL('../node_modules/zxing-wasm/dist/full/zxing_full.wasm', import.meta.url))
  prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.length) as ArrayBuffer } })
})

test.each([
  ['QRCode', qris],
  ['EAN13', '8991234567891'],
  ['EAN8', '12345670'],
  ['UPCA', '012345678905'],
  ['Code128', 'JP1234567890'],
  ['Code39', 'PAKET-42'],
  ['ITF', '12345678901231'],
] as const)('reads %s', async (format, text) => {
  const { image } = await writeBarcode(text, { format, scale: 4 })
  const [raw] = await readBarcodes(image!, { formats: FORMATS, maxNumberOfSymbols: 1 })
  const found = toCode(raw)
  expect(found.text).toBe(text)
  expect(found.format).toContain(format)
  expect(isQr(found.format)).toBe(format === 'QRCode')
})

test('a barcode needs two frames that agree, a QR code one', () => {
  const confirm = createConfirm()
  const a = { text: '111', format: 'ITF' }
  const b = { text: '222', format: 'ITF' }
  const qr = { text: 'x', format: 'QRCode' }
  expect([a, b, null, b, b, qr].map(confirm)).toEqual([null, null, null, null, b, qr])
})
