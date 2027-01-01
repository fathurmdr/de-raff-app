import type { Quad } from '../imaging/types'
import type { Word } from './model'

export const OCR_CACHE = 'de-raff-ocr'

export type Question = { type: 'load' } | { type: 'find' | 'read'; image: ImageData; maxSide: number }

/** Quads are fractions of the picture (0..1). `words` are those in the quad with that index. */
export type Answer =
  | { type: 'download'; fraction: number }
  | { type: 'found'; quads: Quad[] }
  | { type: 'words'; index: number; words: Word[] }
  | { type: 'done' }
  | { type: 'error'; message: string }
