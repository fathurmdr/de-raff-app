import type { Quad } from '../imaging/types'

export const OCR_CACHE = 'de-raff-ocr'

export type Question = { type: 'load' } | { type: 'find' | 'read'; image: ImageData; maxSide: number }

/** Quads are fractions of the picture (0..1). `text` belongs to the quad with that index. */
export type Answer =
  | { type: 'download'; fraction: number }
  | { type: 'found'; quads: Quad[] }
  | { type: 'text'; index: number; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string }
