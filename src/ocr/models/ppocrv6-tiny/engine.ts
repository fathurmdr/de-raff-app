import type * as Ort from 'onnxruntime-web/wasm'
import { distance } from '../../../imaging/geometry'
import type { Point, Quad, Raster } from '../../../imaging/types'
import { findBoxes } from '../../boxes'
import type { OcrEngine, Word } from '../../model'

const LINE_HEIGHT = 48
const MIN_WIDTH = 320
const MAX_WIDTH = 3200

// Applied to blue, green, red in this order, which is how the network was trained.
const MEAN = [0.485, 0.456, 0.406]
const STD = [0.229, 0.224, 0.225]

/**
 * The network also knows Chinese. Leaving that out keeps a smudge from turning into a
 * Chinese character, and is faster. What stays: Latin letters, digits, punctuation, money signs.
 */
const isLatin = (c: string) => /^[\u0020-\u024f\u1e00-\u1eff\u2010-\u2044\u20a0-\u20bf\u2122\u2190-\u2193\u2212\u2264\u2265]$/u.test(c)

export async function createEngine(
  ort: typeof Ort,
  det: ArrayBuffer,
  rec: ArrayBuffer,
  dictionary: string[],
): Promise<OcrEngine> {
  const options = { executionProviders: ['wasm'], enableCpuMemArena: false }
  const finder = await ort.InferenceSession.create(new Uint8Array(det), options)
  const reader = await ort.InferenceSession.create(new Uint8Array(rec), options)

  // Class 0 means "no new letter here". After the dictionary comes the space.
  const letters = ['', ...dictionary, ' ']
  const allowed = letters.flatMap((c, i) => (i === 0 || isLatin(c) ? [i] : []))

  async function run(session: Ort.InferenceSession, data: Float32Array, shape: number[]) {
    const input = new ort.Tensor('float32', data, shape)
    const result = await session.run({ [session.inputNames[0]]: input })
    const output = result[session.outputNames[0]]
    const values = (output.data as Float32Array).slice()
    const { dims } = output
    output.dispose()
    return { values, dims }
  }

  async function readQuad(image: Raster, quad: Quad) {
    const [tl, tr, , bl] = quad
    const ratio = distance(tl, tr) / Math.max(1, distance(tl, bl))
    const content = Math.min(MAX_WIDTH, Math.max(8, Math.ceil(LINE_HEIGHT * ratio)))
    const width = Math.max(MIN_WIDTH, content)
    const { values, dims } = await run(reader, lineInput(image, quad, content, width), [1, 3, LINE_HEIGHT, width])
    const classes = dims[2]
    /** Each letter with where it was seen, as a share of the line. */
    const seen: { letter: string; at: number }[] = []
    let sum = 0
    let previous = 0
    for (let step = 0; step < dims[1]; step++) {
      let best = 0
      let chance = -1
      for (const c of allowed) {
        const value = values[step * classes + c]
        if (value > chance) {
          chance = value
          best = c
        }
      }
      if (best && best !== previous) {
        seen.push({ letter: letters[best], at: Math.min(1, ((step + 0.5) * width) / dims[1] / content) })
        sum += chance
      }
      previous = best
    }
    return { words: splitWords(seen, quad), score: seen.length ? sum / seen.length : 0 }
  }

  return {
    async find(image, maxSide) {
      const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
      const w = Math.max(32, Math.round((image.width * scale) / 32) * 32)
      const h = Math.max(32, Math.round((image.height * scale) / 32) * 32)
      const { values } = await run(finder, pageInput(image, w, h), [1, 3, h, w])
      const sx = image.width / w
      const sy = image.height / h
      return findBoxes(values, w, h).map((q) => q.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad)
    },

    async read(image, line) {
      const [tl, tr, br, bl] = line
      if (distance(tl, bl) < 1.5 * distance(tl, tr)) return readQuad(image, line)
      // A tall box is a line on its side. Which way is up only shows by trying both.
      const left = await readQuad(image, [tr, br, bl, tl])
      const right = await readQuad(image, [bl, tl, tr, br])
      return left.score > right.score ? left : right
    },
  }
}

/** Cuts a line at its spaces, and works out which part of the line each word covers. */
export function splitWords(seen: { letter: string; at: number }[], [tl, tr, br, bl]: Quad): Word[] {
  const words: { text: string; from: number; to: number }[] = []
  let text = ''
  let from = 0
  const close = (to: number) => {
    if (text) words.push({ text, from, to })
    text = ''
  }
  for (const { letter, at } of seen) {
    if (letter === ' ') {
      close(at)
      from = at
    } else text += letter
  }
  close(1)
  const between = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  return words.map((w) => ({
    text: w.text,
    quad: [between(tl, tr, w.from), between(tl, tr, w.to), between(bl, br, w.to), between(bl, br, w.from)],
  }))
}

/** The whole picture at w x h, averaging when it gets smaller so thin letters survive. */
function pageInput(image: Raster, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h * 3)
  const n = Math.min(4, Math.max(1, Math.round(image.width / w)))
  const pixel = [0, 0, 0]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      pixel.fill(0)
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          sample(image, ((x + (i + 0.5) / n) * image.width) / w, ((y + (j + 0.5) / n) * image.height) / h, pixel)
        }
      }
      for (let c = 0; c < 3; c++) {
        out[c * w * h + y * w + x] = (pixel[2 - c] / (n * n) / 255 - MEAN[c]) / STD[c]
      }
    }
  }
  return out
}

/** One line of text, straightened. Right of `content` stays grey. */
function lineInput(image: Raster, [tl, tr, br, bl]: Quad, content: number, width: number): Float32Array {
  const out = new Float32Array(width * LINE_HEIGHT * 3)
  const n = Math.min(4, Math.max(1, Math.round(distance(tl, bl) / LINE_HEIGHT)))
  const pixel = [0, 0, 0]
  for (let y = 0; y < LINE_HEIGHT; y++) {
    for (let x = 0; x < content; x++) {
      pixel.fill(0)
      for (let j = 0; j < n; j++) {
        const v = (y + (j + 0.5) / n) / LINE_HEIGHT
        for (let i = 0; i < n; i++) {
          const u = (x + (i + 0.5) / n) / content
          const px = (tl.x * (1 - u) + tr.x * u) * (1 - v) + (bl.x * (1 - u) + br.x * u) * v
          const py = (tl.y * (1 - u) + tr.y * u) * (1 - v) + (bl.y * (1 - u) + br.y * u) * v
          sample(image, px, py, pixel)
        }
      }
      for (let c = 0; c < 3; c++) {
        out[(c * LINE_HEIGHT + y) * width + x] = pixel[2 - c] / (n * n) / 127.5 - 1
      }
    }
  }
  return out
}

/** Adds the colour at a point between pixels to `sum`. */
function sample({ data, width, height }: Raster, px: number, py: number, sum: number[]) {
  const x = Math.min(width - 1, Math.max(0, px - 0.5))
  const y = Math.min(height - 1, Math.max(0, py - 0.5))
  const x0 = x | 0
  const y0 = y | 0
  const right = x0 < width - 1 ? 4 : 0
  const down = y0 < height - 1 ? width * 4 : 0
  const fx = x - x0
  const fy = y - y0
  const i = (y0 * width + x0) * 4
  for (let c = 0; c < 3; c++) {
    sum[c] +=
      (data[i + c] * (1 - fx) + data[i + right + c] * fx) * (1 - fy) +
      (data[i + down + c] * (1 - fx) + data[i + down + right + c] * fx) * fy
  }
}
