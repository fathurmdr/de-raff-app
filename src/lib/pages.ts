import { enhance, type Progress } from '../enhance'
import { NO_ADJUST, isAdjusted, type Adjust } from '../imaging/adjust'
import { detectPhoto, render } from '../imaging/client'
import { isCardShape, type Look } from '../imaging/enhance'
import { FULL_QUAD, type Quad, type Rotation } from '../imaging/types'
import { addPage, type Page } from './store'

/** About 220 dpi on A4: sharp in print, and around 0.5 to 1 MB per page. */
const PAGE_SIDE = 2600
const THUMB_SIDE = 480

export interface Edit {
  corners: Quad
  rotation: Rotation
  filter: Look
  adjust: Adjust
  /** Take the grain out before the filter. */
  smooth: boolean
}

type Shape = Pick<Edit, 'corners' | 'rotation' | 'smooth'>

export async function renderPage(key: string, photo: Blob, { smooth, ...edit }: Edit) {
  const smoothed = smooth ? await smoothPage(key, photo, edit.corners) : undefined
  const enhanced = edit.filter === 'ai' ? await enhancePage(key, photo, { ...edit, smooth }) : undefined
  const draw = (maxSide: number) => render({ key, photo, ...edit, smoothed, enhanced, maxSide })
  const thumb = await draw(THUMB_SIDE)
  const page = await draw(PAGE_SIDE)
  return {
    ...edit,
    smoothed,
    enhanced: isAdjusted(edit.adjust) ? enhanced : undefined,
    result: page.blob,
    thumb: thumb.blob,
    width: page.width,
    height: page.height,
  }
}

// The last result of each model is kept, so saving after a preview is instant.
let lastEnhanced: { key: string; blob: Blob } | null = null
let lastSmoothed: { key: string; blob: Blob } | null = null
const enhancedKey = (key: string, { corners, rotation, smooth }: Shape) =>
  JSON.stringify([key, corners, rotation, smooth])
/** Rotation is left out: turning the page does not make the model run again. */
const smoothedKey = (key: string, corners: Quad) => JSON.stringify([key, corners])

/** Reuses the saved results when a page is opened again, so the models need not run. */
export function rememberModels(page: Page) {
  if (page.smoothed) lastSmoothed = { key: smoothedKey(page.id, page.corners), blob: page.smoothed }
  if (page.filter === 'ai') {
    const key = enhancedKey(page.id, { ...page, smooth: !!page.smoothed })
    lastEnhanced = { key, blob: page.enhanced ?? page.result }
  }
}

/** Full size AI version of a page. */
export async function enhancePage(
  key: string,
  photo: Blob,
  shape: Shape,
  onProgress?: (progress: Progress) => void,
): Promise<Blob> {
  const id = enhancedKey(key, shape)
  if (lastEnhanced?.key === id) return lastEnhanced.blob
  onProgress?.({ stage: 'start', fraction: 0 })
  const { corners, rotation } = shape
  const smoothed = shape.smooth ? await smoothPage(key, photo, corners) : undefined
  const flat = await render({
    key,
    photo,
    corners,
    rotation,
    smoothed,
    filter: 'original',
    maxSide: PAGE_SIDE,
    quality: 0.95,
  })
  const blob = await enhance('ai', flat.blob, onProgress)
  lastEnhanced = { key: id, blob }
  return blob
}

/** The smoothed page when it is there already, without running the model. */
export const knownSmooth = (key: string, corners: Quad): Blob | undefined =>
  lastSmoothed?.key === smoothedKey(key, corners) ? lastSmoothed.blob : undefined

/** Full size page without grain, before any filter and at rotation 0. */
export async function smoothPage(
  key: string,
  photo: Blob,
  corners: Quad,
  onProgress?: (progress: Progress) => void,
): Promise<Blob> {
  const known = knownSmooth(key, corners)
  if (known) return known
  onProgress?.({ stage: 'start', fraction: 0 })
  const flat = await render({ key, photo, corners, rotation: 0, filter: 'original', maxSide: PAGE_SIDE, quality: 0.95 })
  const blob = await enhance('smooth', flat.blob, onProgress)
  lastSmoothed = { key: smoothedKey(key, corners), blob }
  return blob
}

/** Turns a photo into a finished page: finds the edges, straightens, cleans up, saves. */
export async function createPage(photo: Blob, docId?: string): Promise<Page> {
  const id = crypto.randomUUID()
  const corners = (await detectPhoto(id, photo)) ?? FULL_QUAD
  const shape = await render({ key: id, photo, corners, rotation: 0, filter: 'original', maxSide: THUMB_SIDE })
  const rendered = await renderPage(id, photo, {
    corners,
    rotation: 0,
    // On a card the background and the portrait matter, so don't bleach it like paper.
    filter: isCardShape(shape.width, shape.height) ? 'color' : 'auto',
    adjust: NO_ADJUST,
    smooth: false,
  })
  return addPage({ id, photo, ...rendered }, docId)
}
