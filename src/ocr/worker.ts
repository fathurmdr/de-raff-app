import { fetchFiles } from '../enhance/files'
import type { Quad, Raster } from '../imaging/types'
import { OCR_CACHE, type Answer, type Question } from './protocol'
import type { OcrEngine } from './model'
import { ppocr } from './models/ppocrv6-tiny'

const model = ppocr

/** Text this unsure is more often a pattern or a logo. */
const MIN_SCORE = 0.5

const send = (id: number, answer: Answer) => self.postMessage({ id, ...answer })

let ready: Promise<OcrEngine> | null = null
const load = (id: number) =>
  (ready ??= fetchFiles(model.files, (fraction) => send(id, { type: 'download', fraction }), OCR_CACHE)
    .then(model.load)
    .catch((e) => {
      ready = null
      throw e
    }))

const toFractions = (quad: Quad, { width, height }: Raster) =>
  quad.map((p) => ({ x: p.x / width, y: p.y / height })) as Quad

async function handle(id: number, question: Question) {
  const engine = await load(id)
  if (question.type === 'load') return send(id, { type: 'done' })
  const image = question.image as Raster
  const quads = await engine.find(image, question.maxSide)
  send(id, { type: 'found', quads: quads.map((q) => toFractions(q, image)) })
  if (question.type === 'read') {
    for (const [index, quad] of quads.entries()) {
      const { words, score } = await engine.read(image, quad)
      const sure = score < MIN_SCORE ? [] : words
      send(id, { type: 'words', index, words: sure.map((w) => ({ ...w, quad: toFractions(w.quad, image) })) })
    }
  }
  send(id, { type: 'done' })
}

let queue: Promise<void> = Promise.resolve()
self.onmessage = ({ data: { id, question } }: MessageEvent<{ id: number; question: Question }>) => {
  queue = queue.then(() =>
    handle(id, question).catch((error) =>
      send(id, { type: 'error', message: error instanceof Error ? error.message : String(error) }),
    ),
  )
}
