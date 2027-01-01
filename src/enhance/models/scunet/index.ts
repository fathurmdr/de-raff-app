import gpuLoaderUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'
import gpuWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import cpuLoaderUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import cpuWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { EnhanceModel } from '../../model'
import { shrink } from '../../resize'
import scunetUrl from './scunet.onnx?url'
import { looksRight, restoreDetail, runTiles, TILE } from './tiles'

/** Longest side the network sees. Each doubling takes four times as long. */
const WORK_SIZE = 1280

/** The first tile includes preparing the GPU. One that needs longer is no faster than the CPU. */
const GPU_LIMIT = 60_000

const tooSlow = () =>
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error('GPU is too slow')), GPU_LIMIT))

/**
 * SCUNet, Apache 2.0 license (see LICENSE.txt). Takes out grain and JPEG noise. It is heavy:
 * without a GPU one page takes minutes.
 */
export const scunet = (gpu: boolean): EnhanceModel => ({
  cache: 'de-raff-smooth',
  files: [
    gpu ? { url: gpuWasmUrl, bytes: 28_747_738 } : { url: cpuWasmUrl, bytes: 14_848_852 },
    { url: scunetUrl, bytes: 25_693_450 },
  ],

  async load([wasm, file]) {
    const ort = gpu ? await import('onnxruntime-web/webgpu') : await import('onnxruntime-web/wasm')
    ort.env.wasm.wasmPaths = { mjs: new URL(gpu ? gpuLoaderUrl : cpuLoaderUrl, self.location.href).href }
    ort.env.wasm.wasmBinary = wasm
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1
    const open = (provider: 'webgpu' | 'wasm') =>
      ort.InferenceSession.create(new Uint8Array(file), {
        executionProviders: [provider],
        // The weights are 8-bit to keep the download small. The math stays in floats.
        extra: { session: { disable_quant_qdq: '1' } },
      })

    let onGpu = gpu
    let session = await open(gpu ? 'webgpu' : 'wasm').catch((e) => {
      if (!gpu) throw e
      console.warn('GPU', e)
      onGpu = false
      return open('wasm')
    })
    const infer = async (planes: Float32Array<ArrayBuffer>) => {
      const { output } = await session.run({ input: new ort.Tensor('float32', planes, [1, 3, TILE, TILE]) })
      const result = (output.data as Float32Array).slice()
      output.dispose()
      return result
    }

    return async (page, onProgress) => {
      const small = shrink(page, WORK_SIZE)
      const clean = await runTiles(
        small,
        async (planes) => {
          if (onGpu) {
            // Phone GPUs and their drivers vary a lot, so don't take the result on trust.
            try {
              const result = await Promise.race([infer(planes), tooSlow()])
              if (looksRight(planes, result)) return result
              console.warn('GPU gave a broken picture')
            } catch (e) {
              console.warn('GPU', e)
            }
            onGpu = false
            session = await open('wasm')
          }
          return infer(planes)
        },
        onProgress,
      )
      return restoreDetail(page, small, clean)
    }
  },
})
