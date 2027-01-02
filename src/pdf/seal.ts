import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString } from 'pdf-lib'

/**
 * A digital seal: a standard PDF signature over every byte of the file, so any later change shows,
 * here and in other readers that check signatures. The key is made for one file and thrown away.
 * It proves that the file is unchanged, never who sealed it: anyone can make a new seal.
 */

const SEALER = 'Segel De Raff'
/** Room for the signature, in bytes. Ours takes about 1,400. */
const ROOM = 8192
/** As wide as the largest number that can take its place. */
const BLANK = '9999999999'

const crypto = async () => {
  const [pkijs, asn1js] = await Promise.all([import('pkijs'), import('asn1js')])
  return { pkijs, asn1js }
}

const DIGEST = '1.2.840.113549.1.9.4'
const latin1 = new TextDecoder('latin1')
const text = (bytes: Uint8Array, from: number, to: number) => latin1.decode(bytes.subarray(Math.max(0, from), to))

/* ---------- Sealing ---------- */

/** Has to be the last thing that happens to a file. Seals that were on it are broken by then, and taken out. */
export async function seal(file: Blob, now = new Date()): Promise<Blob> {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false })
  const { context, catalog } = doc
  dropSeals(doc)

  const value = context.register(
    context.obj({
      Type: 'Sig',
      Filter: 'Adobe.PPKLite',
      SubFilter: 'adbe.pkcs7.detached',
      ByteRange: [0, Number(BLANK), Number(BLANK), Number(BLANK)],
      Contents: PDFHexString.of('0'.repeat(ROOM * 2)),
      M: PDFString.fromDate(now),
    }),
  )
  const page = doc.getPage(0)
  // No size, so nothing is drawn. 132 is print + locked.
  const field = context.register(
    context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Sig',
      T: PDFString.of(`De Raff ${now.getTime()}`),
      V: value,
      F: 132,
      Rect: [0, 0, 0, 0],
      P: page.ref,
    }),
  )
  page.node.addAnnot(field)
  const form = catalog.getOrCreateAcroForm().dict
  const fields = form.lookupMaybe(PDFName.of('Fields'), PDFArray)
  if (fields) fields.push(field)
  else form.set(PDFName.of('Fields'), context.obj([field]))
  // Signatures exist, and the file may only be added to.
  form.set(PDFName.of('SigFlags'), PDFNumber.of(3))

  const bytes = await doc.save({ useObjectStreams: false, updateFieldAppearances: false })
  const spot = [...seals(bytes)].find((s) => s.range[1] === Number(BLANK))
  if (!spot) throw new Error('Tempat segel tidak ditemukan')
  const open = bytes.indexOf(0x3c, text(bytes, spot.at, spot.at + 400).indexOf('/Contents') + spot.at)
  const close = open + ROOM * 2 + 2
  const old = `${BLANK} ${BLANK} ${BLANK}`
  const at = spot.at + text(bytes, spot.at, spot.at + 200).indexOf(old)
  if (at < spot.at || bytes[close - 1] !== 0x3e) throw new Error('Tempat segel tidak cocok')
  put(bytes, at, `${open} ${close} ${bytes.length - close}`.padEnd(old.length))

  const cms = await sign(around(bytes, open, close), now)
  if (cms.length > ROOM) throw new Error('Segel terlalu besar')
  put(bytes, open + 1, Array.from(cms, (b) => b.toString(16).padStart(2, '0')).join(''))
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
}

function dropSeals({ context, catalog }: PDFDocument) {
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue
    if (object.has(PDFName.of('ByteRange'))) context.delete(ref)
    const value = object.get(PDFName.of('V'))
    const held = value instanceof PDFRef ? context.lookup(value) : value
    const isSeal = object.get(PDFName.of('FT')) === PDFName.of('Sig') || (held instanceof PDFDict && held.has(PDFName.of('ByteRange')))
    if (isSeal) object.delete(PDFName.of('V'))
  }
  catalog.delete(PDFName.of('Perms'))
  catalog.delete(PDFName.of('DSS'))
}

function put(bytes: Uint8Array, at: number, value: string) {
  for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i)
}

/** The file without the gap that holds the signature itself. */
function around(bytes: Uint8Array, open: number, close: number, end = bytes.length) {
  const out = new Uint8Array(open + end - close)
  out.set(bytes.subarray(0, open))
  out.set(bytes.subarray(close, end), open)
  return out.buffer
}

async function sign(data: ArrayBuffer, now: Date): Promise<Uint8Array> {
  const { pkijs, asn1js } = await crypto()
  const subtle = globalThis.crypto.subtle
  const keys = await subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )

  const certificate = new pkijs.Certificate()
  certificate.version = 2
  const serial = globalThis.crypto.getRandomValues(new Uint8Array(16))
  // Positive, and without a leading zero.
  serial[0] = (serial[0] & 0x7f) | 0x40
  certificate.serialNumber = new asn1js.Integer({ valueHex: serial.buffer })
  for (const name of [certificate.subject, certificate.issuer]) {
    name.typesAndValues.push(
      new pkijs.AttributeTypeAndValue({ type: '2.5.4.3', value: new asn1js.Utf8String({ value: SEALER }) }),
    )
  }
  certificate.notBefore.value = new Date(now.getTime() - 86_400_000)
  // The short date format in certificates ends at 2049.
  certificate.notAfter.value = new Date(Date.UTC(Math.min(now.getUTCFullYear() + 20, 2049), 0, 1))
  certificate.extensions = [
    // Digital signature and non-repudiation.
    new pkijs.Extension({
      extnID: '2.5.29.15',
      critical: true,
      extnValue: new asn1js.BitString({ valueHex: new Uint8Array([0xc0]).buffer, unusedBits: 6 }).toBER(),
    }),
  ]
  await certificate.subjectPublicKeyInfo.importKey(keys.publicKey)
  await certificate.sign(keys.privateKey, 'SHA-256')

  const attribute = (type: string, value: object) => new pkijs.Attribute({ type, values: [value] })
  const cms = new pkijs.SignedData({
    version: 1,
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: pkijs.ContentInfo.DATA }),
    signerInfos: [
      new pkijs.SignerInfo({
        version: 1,
        sid: new pkijs.IssuerAndSerialNumber({ issuer: certificate.issuer, serialNumber: certificate.serialNumber }),
        signedAttrs: new pkijs.SignedAndUnsignedAttributes({
          type: 0,
          attributes: [
            attribute('1.2.840.113549.1.9.3', new asn1js.ObjectIdentifier({ value: pkijs.ContentInfo.DATA })),
            attribute('1.2.840.113549.1.9.5', new asn1js.UTCTime({ valueDate: now })),
            attribute(
              DIGEST,
              new asn1js.OctetString({ valueHex: await subtle.digest('SHA-256', data) }),
            ),
          ],
        }),
      }),
    ],
    certificates: [certificate],
  })
  await cms.sign(keys.privateKey, 0, 'SHA-256', data)
  const content = new pkijs.ContentInfo({ contentType: pkijs.ContentInfo.SIGNED_DATA, content: cms.toSchema(true) })
  return new Uint8Array(content.toSchema().toBER(false))
}

/* ---------- Checking ---------- */

const CHUNK = 1 << 22
const NAME = '/ByteRange'
const TIMESTAMP = '1.2.840.113549.1.9.16.1.4'

function same(a: ArrayBuffer | Uint8Array, b: ArrayBuffer) {
  const [x, y] = [new Uint8Array(a), new Uint8Array(b)]
  return x.length === y.length && x.every((value, i) => value === y[i])
}

/** Where each seal says what it covers. That part of a PDF is never compressed. */
function* seals(bytes: Uint8Array): Generator<{ at: number; range: number[] }> {
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const part = text(bytes, start, start + CHUNK + NAME.length - 1)
    for (let i = part.indexOf(NAME); i >= 0; i = part.indexOf(NAME, i + 1)) {
      const at = start + i
      const numbers = /^\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(text(bytes, at, at + 200))
      if (numbers) yield { at, range: numbers.slice(1).map(Number) }
    }
  }
}

/** Also true for an e-meterai, and for a signature from any other app. */
export async function hasSeal(file: Blob): Promise<boolean> {
  return !seals(new Uint8Array(await file.arrayBuffer())).next().done
}

export interface Seal {
  /** `later` is intact, but the file was added to afterwards. `unknown` is a kind that can't be checked here. */
  state: 'intact' | 'later' | 'broken' | 'unknown'
  /** The name in the certificate, which nobody has confirmed. Missing for seals made by De Raff. */
  name?: string
  /** By the clock of whoever sealed it. */
  at?: Date
}

/** Every seal on the file, oldest first. */
export async function checkSeals(file: Blob): Promise<Seal[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const found = [...seals(bytes)].sort((a, b) => a.range[2] + a.range[3] - b.range[2] - b.range[3])
  const checked: Seal[] = []
  for (const one of found) checked.push(await check(bytes, one))
  return checked
}

async function check(bytes: Uint8Array, { at, range }: { at: number; range: number[] }): Promise<Seal> {
  const [start, open, close, rest] = range
  const end = close + rest
  const dated = dateOf(bytes, at, open, close)
  // What is left out must be the signature and nothing else, or changes could hide there.
  const gap = close > open && end <= bytes.length ? text(bytes, open, close) : ''
  if (start !== 0 || !/^<[0-9a-fA-F\s]*>$/.test(gap)) return { state: 'broken', at: dated }

  const { pkijs, asn1js } = await crypto()
  let cms: InstanceType<typeof pkijs.SignedData>
  let name: string | undefined
  let signedAt: Date | undefined
  try {
    const hex = gap.replace(/[<>\s]/g, '')
    const der = Uint8Array.from({ length: hex.length >> 1 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
    // Zeros fill up the room behind it.
    const parsed = asn1js.fromBER(der.buffer)
    if (parsed.offset === -1) return { state: 'broken', at: dated }
    cms = new pkijs.SignedData({ schema: new pkijs.ContentInfo({ schema: parsed.result }).content })
    const signer = cms.signerInfos[0]
    const time = signer.signedAttrs?.attributes.find((a) => a.type === '1.2.840.113549.1.9.5')?.values[0]
    if (time && 'toDate' in time) signedAt = (time as { toDate: () => Date }).toDate()
    name = await nameOf(cms)
  } catch (e) {
    console.error(e)
    return { state: 'unknown', at: dated }
  }

  const about = { name: name === SEALER ? undefined : name, at: signedAt ?? dated }
  const data = around(bytes, open, close, end)
  try {
    const matches = await covers(data)
    if (matches === undefined) return { state: 'unknown', ...about }
    if (!matches) return { state: 'broken', ...about }
    const answer = await cms.verify({ signer: 0, checkChain: false, data, extendedMode: true })
    if (!answer.signatureVerified) return { state: 'broken', ...about }
  } catch (e) {
    console.error(e)
    return { state: 'unknown', ...about }
  }
  return { state: /\S/.test(text(bytes, end, bytes.length)) ? 'later' : 'intact', ...about }

  /**
   * Whether the signature is about these bytes. `verify` only looks at content packed inside the
   * signature when there is any, and would accept a signature taken from another file.
   */
  async function covers(content: ArrayBuffer): Promise<boolean | undefined> {
    const { eContent, eContentType } = cms.encapContentInfo
    if (eContentType === TIMESTAMP) {
      return eContent && pkijs.TSTInfo.fromBER(eContent.getValue()).verify({ data: content })
    }
    // An old kind of signature packs the SHA-1 of the file.
    if (eContent) return same(eContent.getValue(), await globalThis.crypto.subtle.digest('SHA-1', content))
    const signer = cms.signerInfos[0]
    const noted = signer.signedAttrs?.attributes.find((a) => a.type === DIGEST)?.values[0] as
      | { valueBlock: { valueHexView: Uint8Array } }
      | undefined
    // Without it the signature is over the file itself, which `verify` checks.
    if (!noted) return !signer.signedAttrs || undefined
    const engine = pkijs.getCrypto(true)
    const hash = engine.getAlgorithmByOID(signer.digestAlgorithm.algorithmId)
    if (!('name' in hash)) return undefined
    return same(noted.valueBlock.valueHexView, await engine.digest(hash.name, content))
  }

  async function nameOf(signed: typeof cms) {
    const sid = signed.signerInfos[0].sid
    const own = signed.certificates?.find(
      (c) =>
        c instanceof pkijs.Certificate &&
        (!(sid instanceof pkijs.IssuerAndSerialNumber) || c.serialNumber.isEqual(sid.serialNumber)),
    )
    if (!(own instanceof pkijs.Certificate)) return undefined
    const common = own.subject.typesAndValues.find((t) => t.type === '2.5.4.3')
    return common && String(common.value.valueBlock.value)
  }
}

/** The date written next to the signature, for kinds that don't carry one themselves. */
function dateOf(bytes: Uint8Array, at: number, open: number, close: number): Date | undefined {
  // From the start of the object that holds it. The long part in the middle is the signature.
  const first = Math.min(at, open)
  const before = text(bytes, first - 1000, first)
  const near = `${before.slice(before.lastIndexOf(' obj') + 1)} ${text(bytes, at, open > at ? Math.min(open, at + 1000) : at + 1000)} ${text(bytes, close, close + 600).split('endobj')[0]}`
  const m = /\/M\s*\(D(?::|\\072)(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:([+-])(\d\d)'?(\d\d)|Z)?/.exec(near)
  if (!m) return undefined
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number)
  const shift = m[7] ? (m[7] === '-' ? 1 : -1) * (Number(m[8]) * 60 + Number(m[9])) : 0
  return new Date(Date.UTC(year, month - 1, day, hour, minute + shift, second))
}
