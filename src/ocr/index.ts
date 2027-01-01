import indUrl from '@tesseract.js-data/ind/4.0.0_best_int/ind.traineddata.gz?url'
import engUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'
import { fetchFiles, hasFiles } from '../enhance/files'
import { OCR_CACHE } from './cache'
import { OcrEngine } from './engine'

/**
 * Reads the text in a picture, on the device, with Tesseract. Indonesian and English are
 * always used together, so nobody has to pick a language.
 */

const FILES = [
  { url: indUrl, bytes: 1_194_182 },
  { url: engUrl, bytes: 2_952_873 },
  // Not used directly. Tesseract asks for it by URL, and the service worker then answers
  // from this same cache, so reading also works offline.
  { url: coreUrl, bytes: 3_899_472 },
]

export const ocrDownloadSize = FILES.reduce((sum, f) => sum + f.bytes, 0)

export const isOcrDownloaded = () => hasFiles(FILES, OCR_CACHE).catch(() => false)

export interface OcrProgress {
  /** Set while the files are being downloaded, 0..1. */
  download?: number
  /** Which picture is being read, from 0, and how far along it is, 0..1. */
  image: number
  done: number
}

/** Returns the text of each picture. Stop it with `signal`, which also frees the memory. */
export async function readText(
  images: Blob[],
  onProgress: (p: OcrProgress) => void,
  signal: AbortSignal,
): Promise<string[]> {
  const [ind, eng] = await fetchFiles(
    FILES,
    (download) => onProgress({ download: download < 1 ? download : undefined, image: 0, done: 0 }),
    OCR_CACHE,
  )
  signal.throwIfAborted()

  const engine = new OcrEngine()
  const stop = () => engine.close()
  signal.addEventListener('abort', stop, { once: true })
  try {
    await engine.start(new URL(coreUrl, location.href).href, [
      { code: 'ind', data: new Uint8Array(ind) },
      { code: 'eng', data: new Uint8Array(eng) },
    ])
    const texts: string[] = []
    for (const [image, blob] of images.entries()) {
      onProgress({ image, done: 0 })
      texts.push(await engine.read(blob, (done) => onProgress({ image, done })))
    }
    return texts
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}
