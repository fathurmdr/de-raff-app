import type { Raster } from '../imaging/types'

/** A file the model needs, served from our own site. Downloaded once, then kept offline. */
export interface ModelFile {
  url: string
  /** Download size, for the progress bar and for asking before using mobile data. */
  bytes: number
}

/**
 * What a model has to provide. To swap a model, write another one of these and point its
 * job in ./active.ts to it. Nothing else changes.
 */
export interface EnhanceModel {
  /** Where its files are kept, when that is not together with those of the AI filter. */
  cache?: string
  files: ModelFile[]
  /** Gets the contents of `files`, in order. Runs in a worker, and only once. */
  load: (files: ArrayBuffer[]) => Promise<Enhance>
}

/**
 * Takes a straightened page and returns the cleaned page, at the same size.
 * `onProgress` gets the share of the work that is done (0..1), as often as the model can tell.
 */
export type Enhance = (page: Raster, onProgress: (fraction: number) => void) => Promise<Raster>
