import { bestStep, type Fitted } from './fit'
import { drawPage, release, toBlob, type OpenPdf } from './open'

/** From sharp to barely readable. */
const STEPS = [
  { dpi: 200, quality: 0.8 },
  { dpi: 180, quality: 0.7 },
  { dpi: 160, quality: 0.65 },
  { dpi: 144, quality: 0.6 },
  { dpi: 130, quality: 0.55 },
  { dpi: 115, quality: 0.5 },
  { dpi: 100, quality: 0.45 },
]
type Step = (typeof STEPS)[number]
const SAMPLE = 4
/** What the PDF itself adds for each page. */
const PER_PAGE = 600

async function pageJpeg(pdf: OpenPdf, index: number, { dpi, quality }: Step) {
  const page = await pdf.doc.getPage(index + 1)
  const { width, height } = page.getViewport({ scale: 1 })
  const canvas = await drawPage(page, dpi / 72)
  const image = await toBlob(canvas, 'image/jpeg', quality)
  release(canvas)
  page.cleanup()
  return { image, width, height }
}

/** What the whole file would weigh, going by a few pages spread over it. */
async function estimate(pdf: OpenPdf, step: Step): Promise<{ size: number }> {
  const count = Math.min(SAMPLE, pdf.pageCount)
  let total = 0
  for (let i = 0; i < count; i++) {
    total += (await pageJpeg(pdf, Math.floor(((i + 0.5) * pdf.pageCount) / count), step)).image.size
  }
  return { size: (total / count + PER_PAGE) * pdf.pageCount }
}

/** Whether pages turned into pictures could get under `limit`. */
export const flatFits = async (pdf: OpenPdf, limit: number) =>
  (await estimate(pdf, STEPS[STEPS.length - 1])).size <= limit

/** Turns every page into a picture, as sharp as `limit` allows. Text can't be copied afterwards. */
export async function flattenTo(pdf: OpenPdf, limit: number, onPage?: (done: number) => void): Promise<Fitted<Blob>> {
  const { PDFDocument } = await import('pdf-lib')
  let { step } = await bestStep(STEPS, (s) => estimate(pdf, s), limit)
  for (; ; step++) {
    const flat = await PDFDocument.create()
    for (let i = 0; i < pdf.pageCount; i++) {
      onPage?.(i)
      const { image, width, height } = await pageJpeg(pdf, i, STEPS[step])
      flat.addPage([width, height]).drawImage(await flat.embedJpg(await image.arrayBuffer()), { x: 0, y: 0, width, height })
    }
    const made = new Blob([(await flat.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
    if (made.size <= limit || step === STEPS.length - 1) return { made, fits: made.size <= limit }
  }
}
