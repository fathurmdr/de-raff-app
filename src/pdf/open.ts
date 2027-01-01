import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { unlock } from './tools'

/** PDF.js draws the pages. It is loaded on demand, so the first screen stays light. */
let library: Promise<typeof import('pdfjs-dist')> | null = null
const pdfjs = () =>
  (library ??= (async () => {
    // The legacy build also runs on phones that are a few years old.
    const [lib, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs') as Promise<typeof import('pdfjs-dist')>,
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ])
    lib.GlobalWorkerOptions.workerSrc = worker.default
    return lib
  })().catch((e) => {
    library = null
    throw e
  }))

export interface OpenPdf {
  /** Without the extension. */
  name: string
  /** Never encrypted: a locked file is unlocked while opening. */
  file: Blob
  doc: PDFDocumentProxy
  pageCount: number
  /** It had a password, which results made from it no longer have. */
  wasLocked: boolean
}

export class NeedsPassword extends Error {
  readonly wrong: boolean
  constructor(wrong: boolean) {
    super('Butuh password')
    this.wrong = wrong
  }
}

async function load(file: Blob, password?: string) {
  const lib = await pdfjs()
  const base = new URL('/pdfjs/', location.href).href
  const task = lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    password,
    cMapUrl: `${base}cmaps/`,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
  })
  try {
    return await task.promise
  } catch (e) {
    void task.destroy()
    if (e instanceof lib.PasswordException) throw new NeedsPassword(e.code === lib.PasswordResponses.INCORRECT_PASSWORD)
    throw e
  }
}

export async function openPdf(file: Blob, name: string, password?: string): Promise<OpenPdf> {
  let doc = await load(file, password)
  const locked = password !== undefined || (await doc.getPermissions()) !== null
  if (locked) {
    close(doc)
    file = await unlock(file, password ?? '')
    doc = await load(file)
  }
  return { name: name.replace(/\.pdf$/i, ''), file, doc, pageCount: doc.numPages, wasLocked: password !== undefined }
}

const close = (doc: PDFDocumentProxy) => void doc.loadingTask.destroy()
export const closePdf = (pdf: OpenPdf) => close(pdf.doc)

/** Canvases above this many pixels come out blank on iPhones. */
const MAX_PIXELS = 12_000_000

export async function drawPage(page: PDFPageProxy, wantedScale: number): Promise<HTMLCanvasElement> {
  const size = page.getViewport({ scale: 1 })
  const scale = Math.min(wantedScale, Math.sqrt(MAX_PIXELS / (size.width * size.height)))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  await page.render({ canvas, viewport }).promise
  return canvas
}

export const toBlob = (canvas: HTMLCanvasElement, type = 'image/jpeg', quality = 0.85) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas kosong'))), type, quality),
  )

/** Height over width of every page, as it is shown. */
export const pageRatios = (pdf: OpenPdf) =>
  Promise.all(
    Array.from({ length: pdf.pageCount }, async (_, i) => {
      const { width, height } = (await pdf.doc.getPage(i + 1)).getViewport({ scale: 1 })
      return height / width
    }),
  )

/** A picture of one page, `maxSide` pixels on its longest side. */
export async function pageImage(pdf: OpenPdf, index: number, maxSide: number): Promise<Blob> {
  const page = await pdf.doc.getPage(index + 1)
  const size = page.getViewport({ scale: 1 })
  const canvas = await drawPage(page, maxSide / Math.max(size.width, size.height))
  const blob = await toBlob(canvas)
  release(canvas)
  return blob
}

/** iOS holds on to canvas memory until the canvas is made small. */
export function release(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0
}
