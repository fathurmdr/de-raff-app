import type { ReadInputBarcodeFormat } from 'zxing-wasm/reader'

/** What the reader found. `format` is the name zxing uses, such as QRCode or EAN13. */
export interface Code {
  text: string
  format: string
}

/** QR, plus the barcodes found on products (EAN, UPC) and on parcels and labels (the rest). */
export const FORMATS: ReadInputBarcodeFormat[] = ['QRCode', 'EANUPC', 'Code128', 'Code39', 'Code93', 'ITF', 'Codabar']

/**
 * The reader pads American UPC codes to 13 digits. This gives back the 12 that are printed
 * on the product. The short UPC-E form becomes the full UPC-A number it stands for.
 */
export function toCode({ text, format }: Code): Code {
  const upc = (format === 'EAN13' || format === 'UPCA' || format === 'UPCE') && /^0\d{12}$/.test(text)
  return upc ? { text: text.slice(1), format: 'UPCA' } : { text, format }
}

const NAMES: Record<string, string> = {
  EAN13: 'EAN-13',
  EAN8: 'EAN-8',
  UPCA: 'UPC-A',
  ISBN: 'ISBN',
  Code128: 'Code 128',
  Code39: 'Code 39',
  Code93: 'Code 93',
  ITF: 'ITF',
  ITF14: 'ITF-14',
  Codabar: 'Codabar',
}

export const formatName = (format: string) => NAMES[format] ?? format

export const isQr = (format: string) => /QR/i.test(format)

/**
 * A QR code repairs and checks itself. Stripes have a weak check or none at all, so a blurry
 * frame can give a wrong number. Those only count once two frames in a row agree.
 */
export function createConfirm() {
  let last = ''
  return (code: Code | null): Code | null => {
    if (!code || isQr(code.format)) {
      last = ''
      return code
    }
    const key = `${code.format} ${code.text}`
    const sure = key === last
    last = sure ? '' : key
    return sure ? code : null
  }
}
