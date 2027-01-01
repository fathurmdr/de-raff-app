import { enhance } from '../enhance'
import { detectPhoto, render } from '../imaging/client'
import { FULL_QUAD, type Quad, type Rotation } from '../imaging/types'
import { addPage, type Look, type Page } from './store'

/** About 220 dpi on A4: sharp in print, and around 0.5 to 1 MB per page. */
const PAGE_SIDE = 2600
const THUMB_SIDE = 480

export interface Edit {
  corners: Quad
  rotation: Rotation
  filter: Look
}

export async function renderPage(key: string, photo: Blob, edit: Edit) {
  const { corners, rotation, filter } = edit
  const draw = (maxSide: number, id: Exclude<Look, 'ai'>) =>
    render({ key, photo, corners, rotation, filter: id, maxSide })

  if (filter === 'ai') {
    const page = await draw(PAGE_SIDE, 'original')
    const result = await enhancePage(key, photo, edit)
    return { ...edit, result, thumb: await shrink(result, THUMB_SIDE), width: page.width, height: page.height }
  }
  const thumb = await draw(THUMB_SIDE, filter)
  const page = await draw(PAGE_SIDE, filter)
  return { ...edit, result: page.blob, thumb: thumb.blob, width: page.width, height: page.height }
}

let lastEnhanced: { key: string; blob: Blob } | null = null
const enhancedKey = (key: string, { corners, rotation }: Pick<Edit, 'corners' | 'rotation'>) =>
  JSON.stringify([key, corners, rotation])

/** Reuses the saved AI result when a page is opened again, so the model need not run. */
export function rememberEnhanced(page: Page) {
  if (page.filter === 'ai') lastEnhanced = { key: enhancedKey(page.id, page), blob: page.result }
}

/** Full size AI version of a page. The last one is kept, so saving after a preview is instant. */
export async function enhancePage(
  key: string,
  photo: Blob,
  { corners, rotation }: Pick<Edit, 'corners' | 'rotation'>,
  onDownload?: (fraction: number) => void,
): Promise<Blob> {
  const id = enhancedKey(key, { corners, rotation })
  if (lastEnhanced?.key === id) return lastEnhanced.blob
  const flat = await render({ key, photo, corners, rotation, filter: 'original', maxSide: PAGE_SIDE, quality: 0.95 })
  const blob = await enhance(flat.blob, onDownload)
  lastEnhanced = { key: id, blob }
  return blob
}

async function shrink(image: Blob, maxSide: number): Promise<Blob> {
  const bitmap = await createImageBitmap(image)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas kosong'))), 'image/jpeg', 0.85),
  )
}

/** Turns a photo into a finished page: finds the edges, straightens, cleans up, saves. */
export async function createPage(photo: Blob, docId?: string): Promise<Page> {
  const id = crypto.randomUUID()
  const corners = (await detectPhoto(id, photo)) ?? FULL_QUAD
  const rendered = await renderPage(id, photo, { corners, rotation: 0, filter: 'auto' })
  return addPage({ id, photo, ...rendered }, docId)
}
