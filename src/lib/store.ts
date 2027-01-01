import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Adjust } from '../imaging/adjust'
import type { Look } from '../imaging/enhance'
import type { Quad, Rotation } from '../imaging/types'

/** Everything lives in IndexedDB on the device. Nothing is ever uploaded. */

export interface Doc {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  /** Page order. */
  pageIds: string[]
  /** Set between tapping Hapus and the end of the time to undo it. Such a document is not listed. */
  deletedAt?: number
}

/** How long a deleted document can be brought back. */
export const UNDO_MS = 6000

export interface Page {
  id: string
  docId: string
  /** The untouched photo. Always kept, so any edit can be redone. */
  photo: Blob
  corners: Quad
  rotation: Rotation
  filter: Look
  /** Missing on pages saved before adjustments existed. */
  adjust?: Adjust
  /** The AI result before adjustments, so they can be changed without running the model again. */
  enhanced?: Blob
  /** The straightened page without grain, at rotation 0. Only on pages where that is switched on. */
  smoothed?: Blob
  /** The finished page, as JPEG. */
  result: Blob
  thumb: Blob
  width: number
  height: number
}

interface Schema extends DBSchema {
  docs: { key: string; value: Doc }
  pages: { key: string; value: Page }
}

let connection: Promise<IDBPDatabase<Schema>> | null = null
const db = () =>
  (connection ??= openDB<Schema>('de-raff', 1, {
    upgrade(d) {
      d.createObjectStore('docs', { keyPath: 'id' })
      d.createObjectStore('pages', { keyPath: 'id' })
    },
  }))

export async function listDocs(): Promise<{ doc: Doc; cover?: Blob }[]> {
  const d = await db()
  const all = await d.getAll('docs')
  // Left over when the app was closed before the time to undo was up. The margin is for
  // another tab where that time is still running.
  const expired = all.filter((doc) => doc.deletedAt && doc.deletedAt < Date.now() - 2 * UNDO_MS)
  await Promise.all(expired.map((doc) => deleteDoc(doc.id)))
  const docs = all.filter((doc) => !doc.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt)
  return Promise.all(
    docs.map(async (doc) => ({ doc, cover: (await d.get('pages', doc.pageIds[0]))?.thumb })),
  )
}

export async function getDoc(id: string): Promise<{ doc: Doc; pages: Page[] } | null> {
  const tx = (await db()).transaction(['docs', 'pages'])
  const doc = await tx.objectStore('docs').get(id)
  if (!doc) return null
  const pages = await Promise.all(doc.pageIds.map((p) => tx.objectStore('pages').get(p)))
  return { doc, pages: pages.filter((p) => p !== undefined) }
}

export const getPage = async (id: string) => (await db()).get('pages', id)

/** Adds a page at the end of a document. Without `docId`, starts a new document. */
export async function addPage(page: Omit<Page, 'docId'>, docId?: string): Promise<Page> {
  const now = Date.now()
  const tx = (await db()).transaction(['docs', 'pages'], 'readwrite')
  const existing = docId ? await tx.objectStore('docs').get(docId) : undefined
  const doc: Doc = existing ?? {
    id: crypto.randomUUID(),
    name: defaultName(now),
    createdAt: now,
    updatedAt: now,
    pageIds: [],
  }
  const saved: Page = { ...page, docId: doc.id }
  await Promise.all([
    tx.objectStore('pages').put(saved),
    tx.objectStore('docs').put({ ...doc, updatedAt: now, pageIds: [...doc.pageIds, page.id] }),
    tx.done,
  ])
  // Ask the browser not to clear scans when the device runs low on space.
  void navigator.storage?.persist?.()
  return saved
}

export async function updatePage(page: Page): Promise<void> {
  const tx = (await db()).transaction(['docs', 'pages'], 'readwrite')
  const doc = await tx.objectStore('docs').get(page.docId)
  if (doc) {
    await tx.objectStore('pages').put(page)
    await tx.objectStore('docs').put({ ...doc, updatedAt: Date.now() })
  }
  await tx.done
}

export async function updateDoc(id: string, change: Partial<Pick<Doc, 'name' | 'pageIds'>>) {
  const tx = (await db()).transaction('docs', 'readwrite')
  const doc = await tx.store.get(id)
  if (doc) await tx.store.put({ ...doc, ...change, updatedAt: Date.now() })
  await tx.done
}

/** Hides a document, or brings it back. Call `deleteDoc` once it can no longer be undone. */
export async function markDeleted(id: string, deleted: boolean) {
  const tx = (await db()).transaction('docs', 'readwrite')
  const doc = await tx.store.get(id)
  if (doc) await tx.store.put({ ...doc, deletedAt: deleted ? Date.now() : undefined })
  await tx.done
}

export async function deleteDoc(id: string) {
  const tx = (await db()).transaction(['docs', 'pages'], 'readwrite')
  const doc = await tx.objectStore('docs').get(id)
  await Promise.all([
    ...(doc?.pageIds ?? []).map((p) => tx.objectStore('pages').delete(p)),
    tx.objectStore('docs').delete(id),
    tx.done,
  ])
}

export async function deleteAllDocs() {
  const tx = (await db()).transaction(['docs', 'pages'], 'readwrite')
  await Promise.all([tx.objectStore('docs').clear(), tx.objectStore('pages').clear(), tx.done])
}

/** Removes one page. A document without pages is removed too. Returns true in that case. */
export async function deletePage(docId: string, pageId: string): Promise<boolean> {
  const tx = (await db()).transaction(['docs', 'pages'], 'readwrite')
  const docs = tx.objectStore('docs')
  const doc = await docs.get(docId)
  await tx.objectStore('pages').delete(pageId)
  const pageIds = doc?.pageIds.filter((p) => p !== pageId) ?? []
  if (doc && pageIds.length) await docs.put({ ...doc, pageIds, updatedAt: Date.now() })
  else await docs.delete(docId)
  await tx.done
  return pageIds.length === 0
}

function defaultName(time: number) {
  const date = new Intl.DateTimeFormat('id', { day: 'numeric', month: 'short', year: 'numeric' })
  const clock = new Intl.DateTimeFormat('id', { hour: '2-digit', minute: '2-digit' })
  return `Scan ${date.format(time)} ${clock.format(time)}`
}
