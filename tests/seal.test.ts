import { PDFDocument } from 'pdf-lib'
import { expect, test } from 'vitest'
import { checkSeals, hasSeal, seal } from '../src/pdf/seal'
import { writeFileSync } from 'node:fs'

async function plain(pages = 2) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([300, 400]).drawText(`Halaman ${i + 1} Rp100`)
  return new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>])
}
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
const states = async (b: Blob | Uint8Array) => (await checkSeals(b instanceof Blob ? b : new Blob([b as Uint8Array<ArrayBuffer>]))).map((s) => s.state)

const sealed = await seal(await plain(), new Date('2027-01-02T04:00:00Z'))
if (process.env.SEAL_OUT) writeFileSync(process.env.SEAL_OUT, await bytesOf(sealed))

test('a sealed file opens and reads as intact', async () => {
  expect(await hasSeal(await plain())).toBe(false)
  expect(await hasSeal(sealed)).toBe(true)
  expect(await checkSeals(sealed)).toEqual([{ state: 'intact', name: undefined, at: new Date('2027-01-02T04:00:00Z') }])
  expect((await PDFDocument.load(await sealed.arrayBuffer())).getPageCount()).toBe(2)
})

test('one changed byte breaks the seal, wherever it is', async () => {
  const bytes = await bytesOf(sealed)
  const gap = new TextDecoder('latin1').decode(bytes).indexOf('<3082')
  for (const at of [9, 200, gap - 40, gap + 16384 + 20, bytes.length - 8]) {
    const changed = bytes.slice()
    changed[at] ^= 1
    expect(await states(changed), `byte ${at}`).not.toContain('intact')
  }
})

test('a changed byte in the signed content is called broken, not unknown', async () => {
  const bytes = await bytesOf(sealed)
  bytes[200] ^= 1
  expect(await states(bytes)).toEqual(['broken'])
})

test('something added at the end is not called intact', async () => {
  expect(await states(new Blob([sealed, '\n5 0 obj\n<<>>\nendobj\n']))).toEqual(['later'])
  expect(await states(new Blob([sealed, '\n']))).toEqual(['intact'])
})

test('nothing can hide in the gap that the seal leaves out', async () => {
  const bytes = await bytesOf(sealed)
  const gap = new TextDecoder('latin1').decode(bytes).indexOf('<3082')
  bytes.set(new TextEncoder().encode('>/X(hidden)/Y<'), gap + 12000)
  expect(await states(bytes)).toEqual(['broken'])
})

test('sealing again leaves only the new seal', async () => {
  expect(await states(await seal(sealed))).toEqual(['intact'])
})

test('a file that was saved again is not intact', async () => {
  const doc = await PDFDocument.load(await sealed.arrayBuffer())
  doc.getPage(0).drawText('Rp900')
  const states_ = await states(new Blob([(await doc.save({ useObjectStreams: false })) as Uint8Array<ArrayBuffer>]))
  expect(states_).toEqual(['broken'])
})

test('a signature over its own content, not over the file, is not accepted', async () => {
  const pkijs = await import('pkijs')
  const asn1js = await import('asn1js')
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const certificate = new pkijs.Certificate()
  certificate.serialNumber = new asn1js.Integer({ value: 7 })
  certificate.notBefore.value = certificate.notAfter.value = new Date()
  await certificate.subjectPublicKeyInfo.importKey(keys.publicKey)
  await certificate.sign(keys.privateKey, 'SHA-256')
  const cms = new pkijs.SignedData({
    encapContentInfo: new pkijs.EncapsulatedContentInfo({
      eContentType: pkijs.ContentInfo.DATA,
      eContent: new asn1js.OctetString({ valueHex: new Uint8Array(20).buffer }),
    }),
    signerInfos: [
      new pkijs.SignerInfo({
        sid: new pkijs.IssuerAndSerialNumber({ issuer: certificate.issuer, serialNumber: certificate.serialNumber }),
      }),
    ],
    certificates: [certificate],
  })
  await cms.sign(keys.privateKey, 0, 'SHA-256')
  // The signature itself is fine.
  expect(await cms.verify({ signer: 0, data: new ArrayBuffer(1) })).toBe(true)
  const content = new pkijs.ContentInfo({ contentType: pkijs.ContentInfo.SIGNED_DATA, content: cms.toSchema(true) })
  const hex = Array.from(new Uint8Array(content.toSchema().toBER()), (b) => b.toString(16).padStart(2, '0')).join('')
  const bytes = await bytesOf(sealed)
  const gap = new TextDecoder('latin1').decode(bytes).indexOf('<3082')
  bytes.set(new TextEncoder().encode(hex.padEnd(16384, '0')), gap + 1)
  expect(await states(bytes)).toEqual(['broken'])
})
