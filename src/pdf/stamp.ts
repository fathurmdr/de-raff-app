import { concatTransformationMatrix, drawObject, PDFDocument, popGraphicsState, pushGraphicsState, type PDFPage } from 'pdf-lib'
import { drawPage, release, toBlob, type OpenPdf } from './open'
import { arrange } from './tools'

/** Where a signature sits on the page as it is shown, as fractions of the page, from the top left. */
export interface Spot {
  x: number
  y: number
  /** Width. The height follows from the shape of the signature. */
  w: number
}

/** Paints over one page. The canvas is as large as the page. */
export type Paint = (ctx: CanvasRenderingContext2D, width: number, height: number, page: number) => void

/** Sharp enough for small print, and about as large as a scan. */
const SAFE_DPI = 200
const OVERLAY_DPI = 150

/**
 * "Aman": page and stamp become one picture, so there is no separate object to delete or copy.
 * Pages that are not stamped keep their text.
 */
export async function stampFlat(
  pdf: OpenPdf,
  pages: number[],
  paint: Paint,
  onProgress?: (done: number) => void,
): Promise<Blob> {
  const flat = await PDFDocument.create()
  for (const [i, index] of pages.entries()) {
    onProgress?.(i)
    const page = await pdf.doc.getPage(index + 1)
    const size = page.getViewport({ scale: 1 })
    const canvas = await drawPage(page, SAFE_DPI / 72)
    paint(canvas.getContext('2d')!, canvas.width, canvas.height, index)
    const image = await flat.embedJpg(await (await toBlob(canvas)).arrayBuffer())
    release(canvas)
    page.cleanup()
    flat.addPage([size.width, size.height]).drawImage(image, { x: 0, y: 0, width: size.width, height: size.height })
  }
  const flatFile = pdfBlob(await flat.save())
  if (pages.length === pdf.pageCount) return flatFile
  const order = Array.from({ length: pdf.pageCount }, (_, page) => {
    const at = pages.indexOf(page)
    return at < 0 ? { file: 1, page } : { file: 0, page: at }
  })
  return arrange([flatFile, pdf.file], order)
}

/** Without "Aman": the stamp is a layer on top, and the text below can still be selected. */
export async function stampLayer(pdf: OpenPdf, pages: number[], paint: Paint): Promise<Blob> {
  const out = await PDFDocument.load(await pdf.file.arrayBuffer(), { updateMetadata: false })
  for (const index of pages) {
    const page = out.getPage(index)
    const { width, height } = shownSize(page)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round((width * OVERLAY_DPI) / 72)
    canvas.height = Math.round((height * OVERLAY_DPI) / 72)
    paint(canvas.getContext('2d')!, canvas.width, canvas.height, index)
    const image = await out.embedPng(await (await toBlob(canvas, 'image/png')).arrayBuffer())
    release(canvas)
    // pdf-lib closes off the page's own drawing state before it adds to the page.
    const key = page.node.newXObject('Stamp', image.ref)
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(...coverMatrix(visibleBox(page), page.getRotation().angle)),
      drawObject(key),
      popGraphicsState(),
    )
  }
  return pdfBlob(await out.save())
}

const pdfBlob = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })

type Rect = { x: number; y: number; width: number; height: number }

/** Viewers show the part of the crop box that lies on the paper. */
function visibleBox(page: PDFPage): Rect {
  const media = page.getMediaBox()
  const crop = page.getCropBox()
  const x = Math.max(media.x, crop.x)
  const y = Math.max(media.y, crop.y)
  const width = Math.min(media.x + media.width, crop.x + crop.width) - x
  const height = Math.min(media.y + media.height, crop.y + crop.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : media
}

function shownSize(page: PDFPage) {
  const { width, height } = visibleBox(page)
  return page.getRotation().angle % 180 ? { width: height, height: width } : { width, height }
}

/** Maps a picture onto the whole page so it is upright when the page is shown rotated. */
export function coverMatrix(
  { x, y, width: w, height: h }: Rect,
  rotation: number,
): [number, number, number, number, number, number] {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return [0, h, -w, 0, x + w, y]
    case 180:
      return [-w, 0, 0, -h, x + w, y + h]
    case 270:
      return [0, -h, w, 0, x, y + h]
    default:
      return [w, 0, 0, h, x, y]
  }
}

/* ---------- What gets painted ---------- */

export type Strength = 'tipis' | 'sedang' | 'tebal'
const ALPHA: Record<Strength, number> = { tipis: 0.16, sedang: 0.28, tebal: 0.42 }

/**
 * Slanted text over the whole page. Every copy differs a little in place, angle and strength,
 * so one recovered copy can't simply be subtracted from all the others.
 */
export function paintWatermark(text: string, strength: Strength, random: () => number = Math.random): Paint {
  return (ctx, width, height) => {
    const size = Math.sqrt(width * height) / 34
    ctx.save()
    ctx.font = `600 ${size}px system-ui, sans-serif`
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    const stepX = ctx.measureText(text).width + size * 2.2
    const stepY = size * 4
    const reach = Math.hypot(width, height) / 2
    ctx.translate(width / 2, height / 2)
    ctx.rotate(-Math.PI / 6)
    const wobble = (amount: number) => (random() - 0.5) * 2 * amount
    for (let row = -Math.ceil(reach / stepY); row * stepY <= reach; row++) {
      const shift = (row % 2) * (stepX / 2)
      const columns = Math.ceil((reach + stepX) / stepX)
      for (let column = -columns; column <= columns; column++) {
        ctx.save()
        ctx.translate(column * stepX + shift + wobble(size * 0.5), row * stepY + wobble(size * 0.5))
        ctx.rotate(wobble(0.05))
        ctx.globalAlpha = ALPHA[strength] * (1 + wobble(0.2))
        // The light edge keeps it readable on photos and dark areas.
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = size / 9
        ctx.strokeText(text, 0, 0)
        ctx.fillStyle = '#33363f'
        ctx.fillText(text, 0, 0)
        ctx.restore()
      }
    }
    ctx.restore()
  }
}

export function paintSignature(image: HTMLCanvasElement, spot: Spot): Paint {
  return (ctx, width, height) => {
    const w = spot.w * width
    ctx.save()
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, spot.x * width, spot.y * height, w, (w * image.height) / image.width)
    ctx.restore()
  }
}
