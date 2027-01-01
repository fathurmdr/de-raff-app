import { readFileSync } from 'node:fs'
import { prepareZXingModule, readBarcodes, writeBarcode } from 'zxing-wasm/full'
import { expect, test } from 'vitest'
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

test('the reader decodes a dense code', async () => {
  const wasm = readFileSync(new URL('../node_modules/zxing-wasm/dist/full/zxing_full.wasm', import.meta.url))
  prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.length) as ArrayBuffer } })
  const { image } = await writeBarcode(qris, { format: 'QRCode', scale: 4 })
  const [found] = await readBarcodes(image!, { formats: ['QRCode'] })
  expect(found.text).toBe(qris)
})
