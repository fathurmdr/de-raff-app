import type { Page } from './store'

export type PaperSize = 'a4' | 'fit'

const A4_SHORT = 595.28
const A4_LONG = 841.89

/** Where a page image goes on the paper, in PDF points. */
export function layoutPage(width: number, height: number, paper: PaperSize) {
  const landscape = width > height
  if (paper === 'fit') {
    const scale = A4_LONG / Math.max(width, height)
    return { paper: [width * scale, height * scale] as [number, number], x: 0, y: 0, width: width * scale, height: height * scale }
  }
  const pw = landscape ? A4_LONG : A4_SHORT
  const ph = landscape ? A4_SHORT : A4_LONG
  const scale = Math.min(pw / width, ph / height)
  const w = width * scale
  const h = height * scale
  return { paper: [pw, ph] as [number, number], x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h }
}

export async function buildPdf(
  name: string,
  pages: Pick<Page, 'result' | 'width' | 'height'>[],
  paper: PaperSize,
): Promise<File> {
  // Loaded on demand, so the first screen stays light.
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setTitle(name)
  pdf.setCreator('De Raff')
  pdf.setProducer('De Raff')
  for (const page of pages) {
    const image = await pdf.embedJpg(await page.result.arrayBuffer())
    const box = layoutPage(page.width, page.height, paper)
    pdf.addPage(box.paper).drawImage(image, box)
  }
  const bytes = await pdf.save()
  return new File([bytes as Uint8Array<ArrayBuffer>], fileName(name), { type: 'application/pdf' })
}

export function fileName(name: string, extension = 'pdf') {
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 100)
  return `${safe || 'Scan'}.${extension}`
}

export function download(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
