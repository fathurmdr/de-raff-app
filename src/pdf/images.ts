import { unzlibSync } from 'fflate'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFObject } from 'pdf-lib'

/** Shrinks the pictures inside a PDF and leaves text, lines and layout alone. */

export interface Squeeze {
  /** Longest side in pixels. Larger pictures are scaled down. */
  maxSide: number
  /** JPEG quality, 0..1. */
  quality: number
}

export type Picture =
  | { kind: 'jpeg'; data: Uint8Array<ArrayBuffer> }
  | { kind: 'rgba'; data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }

/** Turns a picture into a smaller JPEG. Passed in, because it needs the browser. */
export type Encode = (picture: Picture, options: Squeeze) => Promise<{ data: Uint8Array; width: number; height: number }>

const name = (key: string) => PDFName.of(key)

export async function squeezeImages(input: Uint8Array, options: Squeeze, encode: Encode): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(input, { updateMetadata: false })
  for (const [ref, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || object.dict.get(name('Subtype')) !== name('Image')) continue
    const found = read(object)
    if (!found) continue
    let small: Awaited<ReturnType<Encode>>
    try {
      small = await encode(found.picture, options)
    } catch {
      continue // A picture this browser can't decode stays as it is.
    }
    if (small.data.length >= object.contents.length) continue
    const dict = object.dict.clone(pdf.context)
    dict.delete(name('DecodeParms'))
    dict.set(name('Filter'), name('DCTDecode'))
    dict.set(name('Width'), PDFNumber.of(small.width))
    dict.set(name('Height'), PDFNumber.of(small.height))
    dict.set(name('BitsPerComponent'), PDFNumber.of(8))
    // The new JPEG always has three channels. An existing RGB profile still fits it.
    if (found.channels === 1) dict.set(name('ColorSpace'), name('DeviceRGB'))
    pdf.context.assign(ref, PDFRawStream.of(dict, small.data))
  }
  return pdf.save()
}

/** Only plain grey and RGB pictures. Anything special keeps its exact bytes. */
function read({ dict, contents }: PDFRawStream): { picture: Picture; channels: 1 | 3 } | null {
  const number = (key: string) => {
    const value = dict.lookup(name(key))
    return value instanceof PDFNumber ? value.asNumber() : undefined
  }
  if (dict.has(name('Decode')) || String(dict.get(name('ImageMask'))) === 'true') return null
  if (dict.lookup(name('Mask')) instanceof PDFArray) return null
  const alpha = dict.lookup(name('SMask'))
  if (alpha instanceof PDFRawStream && alpha.dict.has(name('Matte'))) return null

  const width = number('Width')
  const height = number('Height')
  const channels = channelCount(dict.lookup(name('ColorSpace')))
  if (!width || !height || !channels || number('BitsPerComponent') !== 8) return null

  const filter = dict.lookup(name('Filter'))
  const filters = filter instanceof PDFArray ? filter.asArray().map(String) : [String(filter)]
  if (filters.length === 1 && filters[0] === '/DCTDecode') {
    return { picture: { kind: 'jpeg', data: stripProfile(contents) }, channels }
  }
  if (filters.length !== 1 || filters[0] !== '/FlateDecode') return null

  let parms = dict.lookup(name('DecodeParms'))
  if (parms instanceof PDFArray) parms = parms.lookup(0)
  const option = (key: string, fallback: number) => {
    const value = parms instanceof PDFDict ? parms.lookup(name(key)) : undefined
    return value instanceof PDFNumber ? value.asNumber() : fallback
  }
  const predictor = option('Predictor', 1)
  if (predictor === 2) return null
  let pixels: Uint8Array
  try {
    pixels = unzlibSync(contents)
  } catch {
    return null
  }
  if (predictor >= 10) {
    if (option('Columns', 1) !== width || option('Colors', 1) !== channels) return null
    pixels = undoPng(pixels, width * channels, channels)
  }
  if (pixels.length < width * height * channels) return null
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0, p = 0; i < data.length; i += 4, p += channels) {
    data[i] = pixels[p]
    data[i + 1] = pixels[channels === 3 ? p + 1 : p]
    data[i + 2] = pixels[channels === 3 ? p + 2 : p]
    data[i + 3] = 255
  }
  return { picture: { kind: 'rgba', data, width, height }, channels }
}

function channelCount(space: PDFObject | undefined): 1 | 3 | null {
  if (space === name('DeviceRGB')) return 3
  if (space === name('DeviceGray')) return 1
  if (!(space instanceof PDFArray)) return null
  const kind = String(space.lookup(0))
  if (kind === '/CalRGB') return 3
  if (kind === '/CalGray') return 1
  if (kind !== '/ICCBased') return null
  const profile = space.lookup(1)
  const n = profile instanceof PDFRawStream ? String(profile.dict.lookup(name('N'))) : ''
  return n === '3' ? 3 : n === '1' ? 1 : null
}

/** Undoes the per-row PNG filters that many programs apply before compressing. */
export function undoPng(data: Uint8Array, stride: number, step: number): Uint8Array {
  const rows = Math.floor(data.length / (stride + 1))
  const out = new Uint8Array(rows * stride)
  for (let y = 0; y < rows; y++) {
    const type = data[y * (stride + 1)]
    const from = y * (stride + 1) + 1
    const to = y * stride
    for (let x = 0; x < stride; x++) {
      const left = x >= step ? out[to + x - step] : 0
      const up = y ? out[to + x - stride] : 0
      const corner = y && x >= step ? out[to + x - stride - step] : 0
      let guess = 0
      if (type === 1) guess = left
      else if (type === 2) guess = up
      else if (type === 3) guess = (left + up) >> 1
      else if (type === 4) {
        const p = left + up - corner
        const a = Math.abs(p - left)
        const b = Math.abs(p - up)
        const c = Math.abs(p - corner)
        guess = a <= b && a <= c ? left : b <= c ? up : corner
      }
      out[to + x] = data[from + x] + guess
    }
  }
  return out
}

/**
 * Drops the EXIF and colour profile blocks of a JPEG. PDF viewers ignore them, but a browser
 * would use them to rotate or recolour the picture.
 */
export function stripProfile(jpeg: Uint8Array): Uint8Array<ArrayBuffer> {
  const keep: Uint8Array[] = [jpeg.subarray(0, 2)]
  let at = 2
  while (at + 4 <= jpeg.length && jpeg[at] === 0xff && jpeg[at + 1] !== 0xda) {
    const end = at + 2 + ((jpeg[at + 2] << 8) | jpeg[at + 3])
    if (jpeg[at + 1] !== 0xe1 && jpeg[at + 1] !== 0xe2) keep.push(jpeg.subarray(at, end))
    at = end
  }
  keep.push(jpeg.subarray(at))
  const out = new Uint8Array(keep.reduce((n, part) => n + part.length, 0))
  let to = 0
  for (const part of keep) {
    out.set(part, to)
    to += part.length
  }
  return out
}
