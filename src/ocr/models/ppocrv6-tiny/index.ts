import ortLoaderUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { OcrModel } from '../../model'
import detUrl from './det.onnx?url'
import dictionaryUrl from './dictionary.json?url'
import { createEngine } from './engine'
import recUrl from './rec.onnx?url'

/** PP-OCRv6 tiny from PaddleOCR, Apache 2.0 license (see LICENSE.txt). Files are unchanged. */
export const ppocr: OcrModel = {
  files: [
    { url: ortWasmUrl, bytes: 14_848_852 },
    { url: detUrl, bytes: 1_780_590 },
    { url: recUrl, bytes: 4_462_639 },
    { url: dictionaryUrl, bytes: 47_870 },
  ],

  async load([wasm, det, rec, dictionary]) {
    const ort = await import('onnxruntime-web/wasm')
    ort.env.wasm.wasmPaths = { mjs: new URL(ortLoaderUrl, self.location.href).href }
    ort.env.wasm.wasmBinary = wasm
    // Threads need the COOP/COEP headers from vercel.json. Without them it still runs, slower.
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1
    return createEngine(ort, det, rec, JSON.parse(new TextDecoder().decode(dictionary)) as string[])
  },
}
