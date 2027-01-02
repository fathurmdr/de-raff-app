import { enhance, type Progress } from '../enhance'
import { mayBeCard } from '../enhance/colors'
import { NO_ADJUST, isAdjusted, type Adjust } from '../imaging/adjust'
import { detectPhoto, render } from '../imaging/client'
import type { Turned } from '../imaging/worker'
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
}

export async function renderPage(key: string, photo: Blob, edit: Edit) {
  const enhanced = edit.filter === 'ai' ? await enhancePage(key, photo, edit) : undefined
  const draw = (maxSide: number) => render({ key, photo, ...edit, enhanced, maxSide })
  const thumb = await draw(THUMB_SIDE)
  const page = await draw(PAGE_SIDE)
  return {
    ...edit,
    enhanced: isAdjusted(edit.adjust) ? enhanced?.blob : undefined,
    enhancedRotation: enhanced?.rotation,
    cardColors: edit.filter === 'ai',
    result: page.blob,
    thumb: thumb.blob,
    width: page.width,
    height: page.height,
  }
}

let lastEnhanced: { key: string; image: Turned } | null = null
const enhancedKey = (key: string, corners: Quad) => JSON.stringify([key, corners])

/** Reuses the saved AI result when a page is opened again, so the model need not run. */
export function rememberEnhanced(page: Page) {
  // A card that was bleached by an older version is done again.
  if (mayBeCard(page.width, page.height) && !page.cardColors) return
  if (page.filter !== 'ai') return
  const image = page.enhanced
    ? { blob: page.enhanced, rotation: page.enhancedRotation ?? page.rotation }
    : { blob: page.result, rotation: page.rotation }
  lastEnhanced = { key: enhancedKey(page.id, page.corners), image }
}

/**
 * Full size AI version of a page. The last one is kept, so saving after a preview is instant,
 * and turning the page only turns the result.
 */
export async function enhancePage(
  key: string,
  photo: Blob,
  { corners, rotation }: Pick<Edit, 'corners' | 'rotation'>,
  onProgress?: (progress: Progress) => void,
): Promise<Turned> {
  const id = enhancedKey(key, corners)
  if (lastEnhanced?.key === id) return lastEnhanced.image
  onProgress?.({ stage: 'start', fraction: 0 })
  const flat = await render({ key, photo, corners, rotation, filter: 'original', maxSide: PAGE_SIDE, quality: 0.95 })
  const image = { blob: await enhance(flat.blob, onProgress), rotation }
  lastEnhanced = { key: id, image }
  return image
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
  })
  return addPage({ id, photo, ...rendered }, docId)
}
