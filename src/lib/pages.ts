import { detectPhoto, render } from '../imaging/client'
import type { FilterId } from '../imaging/enhance'
import { FULL_QUAD, type Quad, type Rotation } from '../imaging/types'
import { addPage, type Page } from './store'

/** About 220 dpi on A4: sharp in print, and around 0.5 to 1 MB per page. */
const PAGE_SIDE = 2600
const THUMB_SIDE = 480

export interface Edit {
  corners: Quad
  rotation: Rotation
  filter: FilterId
}

export async function renderPage(key: string, photo: Blob, edit: Edit) {
  const thumb = await render({ key, photo, ...edit, maxSide: THUMB_SIDE })
  const page = await render({ key, photo, ...edit, maxSide: PAGE_SIDE })
  return { ...edit, result: page.blob, thumb: thumb.blob, width: page.width, height: page.height }
}

/** Turns a photo into a finished page: finds the edges, straightens, cleans up, saves. */
export async function createPage(photo: Blob, docId?: string): Promise<Page> {
  const id = crypto.randomUUID()
  const corners = (await detectPhoto(id, photo)) ?? FULL_QUAD
  const rendered = await renderPage(id, photo, { corners, rotation: 0, filter: 'auto' })
  return addPage({ id, photo, ...rendered }, docId)
}
