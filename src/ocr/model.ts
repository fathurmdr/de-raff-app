import type { ModelFile } from '../enhance/model'
import type { Quad, Raster } from '../imaging/types'

/** What a text reader has to provide. To swap it, point `model` in ./worker.ts to another one. */
export interface OcrModel {
  files: ModelFile[]
  /** Gets the contents of `files`, in order. */
  load: (files: ArrayBuffer[]) => Promise<OcrEngine>
}

export interface Word {
  text: string
  /** Corners in reading direction, starting at the top left of the word. */
  quad: Quad
}

export interface OcrEngine {
  /** Where the lines of text are, in pixels. A larger `maxSide` finds smaller text, slower. */
  find: (image: Raster, maxSide: number) => Promise<Quad[]>
  /** The words in one of those lines, in order. `score` says how sure it is, 0..1. */
  read: (image: Raster, line: Quad) => Promise<{ words: Word[]; score: number }>
}
