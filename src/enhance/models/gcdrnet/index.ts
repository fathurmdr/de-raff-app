import ortLoaderUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { createRaster, type Raster } from '../../../imaging/types'
import type { EnhanceModel } from '../../model'
import drnetUrl from './drnet.onnx?url'
import gcnetUrl from './gcnet.onnx?url'

/**
 * GCDRNet, MIT license (see LICENSE.txt). Two networks in a row: GC-Net estimates the
 * light and shadow on the page, DR-Net then cleans up what is left.
 */
export const gcdrnet: EnhanceModel = {
  files: [
    { url: ortWasmUrl, bytes: 14_848_852 },
    { url: gcnetUrl, bytes: 3_019_512 },
    { url: drnetUrl, bytes: 8_048_064 },
  ],

  async load([wasm, gcnetFile, drnetFile]) {
    const ort = await import('onnxruntime-web/wasm')
    ort.env.wasm.wasmPaths = { mjs: new URL(ortLoaderUrl, self.location.href).href }
    ort.env.wasm.wasmBinary = wasm
    // Threads need the COOP/COEP headers from vercel.json. Without them it still runs, slower.
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1
    const options = { executionProviders: ['wasm'], enableCpuMemArena: false }
    const gcnet = await ort.InferenceSession.create(new Uint8Array(gcnetFile), options)
    const drnet = await ort.InferenceSession.create(new Uint8Array(drnetFile), options)

    return async (page, onProgress) => {
      const small = shrink(page, WORK_SIZE)
      const w = Math.ceil(small.width / 32) * 32
      const h = Math.ceil(small.height / 32) * 32
      const n = w * h
      const shape = [1, 3, h, w]

      // First half: the page. Second half: the page with light and shadow divided out.
      const input = new Float32Array(n * 6)
      toPlanes(small, w, h, input)
      const light = await gcnet.run({ input: new ort.Tensor('float32', input.subarray(0, n * 3), shape) })
      const shading = light.output.data as Float32Array
      for (let i = 0; i < n * 3; i++) {
        input[n * 3 + i] = Math.min(1, Math.max(0, input[i] / Math.max(shading[i], 1e-4)))
      }
      light.output.dispose()
      onProgress(GCNET_SHARE)

      const result = await drnet.run({ input: new ort.Tensor('float32', input, [1, 6, h, w]) })
      const clean = (result.output.data as Float32Array).slice()
      result.output.dispose()
      return applyAtFullSize(page, small, clean, w, h)
    }
  },
}

/** GC-Net's part of the total time, measured. */
const GCNET_SHARE = 0.33

/** Longest side the networks see. At 2048 they start to wash out logos. */
const WORK_SIZE = 1280

function shrink(page: Raster, maxSide: number): Raster {
  const scale = Math.min(1, maxSide / Math.max(page.width, page.height))
  if (scale === 1) return page
  const from = new OffscreenCanvas(page.width, page.height)
  from.getContext('2d')!.putImageData(new ImageData(page.data, page.width, page.height), 0, 0)
  const to = new OffscreenCanvas(Math.round(page.width * scale), Math.round(page.height * scale))
  const ctx = to.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(from, 0, 0, to.width, to.height)
  return ctx.getImageData(0, 0, to.width, to.height) as Raster
}

/** The networks expect separate blue, green and red planes (0..1), padded to w x h. */
function toPlanes(img: Raster, w: number, h: number, out: Float32Array) {
  for (let y = 0; y < h; y++) {
    const row = Math.min(img.height - 1, y) * img.width
    for (let x = 0; x < w; x++) {
      const i = (row + Math.min(img.width - 1, x)) * 4
      for (let c = 0; c < 3; c++) out[(2 - c) * w * h + y * w + x] = img.data[i + c] / 255
    }
  }
}

/**
 * The networks work on a smaller copy. Enlarging their output as is would blur the text,
 * so the fine detail that shrinking removed is put back from the full size page.
 */
export function applyAtFullSize(page: Raster, small: Raster, clean: Float32Array, w: number, h: number): Raster {
  const out = createRaster(page.width, page.height)
  const same = page.width === small.width && page.height === small.height
  const sx = small.width / page.width
  const sy = small.height / page.height
  const rgb = [0, 0, 0]
  for (let y = 0; y < page.height; y++) {
    const fy = Math.min(small.height - 1, Math.max(0, (y + 0.5) * sy - 0.5))
    const y0 = fy | 0
    const y1 = Math.min(small.height - 1, y0 + 1)
    const ty = fy - y0
    for (let x = 0; x < page.width; x++) {
      const fx = Math.min(small.width - 1, Math.max(0, (x + 0.5) * sx - 0.5))
      const x0 = fx | 0
      const x1 = Math.min(small.width - 1, x0 + 1)
      const tx = fx - x0
      const o = (y * page.width + x) * 4
      for (let c = 0; c < 3; c++) {
        const p = (2 - c) * w * h
        const after =
          (clean[p + y0 * w + x0] * (1 - tx) + clean[p + y0 * w + x1] * tx) * (1 - ty) +
          (clean[p + y1 * w + x0] * (1 - tx) + clean[p + y1 * w + x1] * tx) * ty
        let detail = 1
        if (!same) {
          const s = small.data
          const before =
            (s[(y0 * small.width + x0) * 4 + c] * (1 - tx) + s[(y0 * small.width + x1) * 4 + c] * tx) * (1 - ty) +
            (s[(y1 * small.width + x0) * 4 + c] * (1 - tx) + s[(y1 * small.width + x1) * 4 + c] * tx) * ty
          detail = Math.min(1.6, Math.max(0.4, (page.data[o + c] + 12) / (before + 12)))
        }
        rgb[c] = Math.min(255, after * detail * 255)
      }
      calmColor(rgb, page.data, o)
      for (let c = 0; c < 3; c++) out.data[o + c] = rgb[c]
      out.data[o + 3] = 255
    }
  }
  return out
}

/** DR-Net pushes skin and logos to garish colors. This caps them near what the photo had. */
function calmColor(rgb: number[], photo: Uint8ClampedArray, o: number) {
  const max = Math.max(rgb[0], rgb[1], rgb[2])
  const min = Math.min(rgb[0], rgb[1], rgb[2])
  if (max < 1) return
  const photoMax = Math.max(photo[o], photo[o + 1], photo[o + 2], 1)
  const photoMin = Math.min(photo[o], photo[o + 1], photo[o + 2])
  const limit = (1.1 * (photoMax - photoMin)) / photoMax + 0.02
  if ((max - min) / max <= limit) return
  // Blends towards gray of the same brightness, so the contrast stays.
  const gray = rgb[0] * 0.3 + rgb[1] * 0.586 + rgb[2] * 0.114
  const keep = (limit * gray) / (max - min - limit * (max - gray))
  for (let c = 0; c < 3; c++) rgb[c] = gray + (rgb[c] - gray) * keep
}
