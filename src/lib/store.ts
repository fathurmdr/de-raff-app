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
  /** The page deleted last, while it can still be brought back. It is not in `pageIds`. */
  deletedPage?: { id: string; index: number; at: number }
}

/** How long a deleted document or page can be brought back. */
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
  /** How far `enhanced` is turned. Missing on older pages, where it is turned like the page. */
  enhancedRotation?: Rotation
  /** Set when the AI result keeps the colors of a card, which it did not do before 0.11.0. */
  cardColors?: boolean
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
  const stale = all.filter((doc) => doc.deletedPage && doc.deletedPage.at < Date.now() - 2 * UNDO_MS)
  await Promise.all(stale.map((doc) => forgetPage(doc.id)))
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
    doc?.deletedPage && tx.objectStore('pages').delete(doc.deletedPage.id),
    tx.objectStore('docs').delete(id),
    tx.done,
  ])
}

export async function deleteAllDocs() {
  const tx = (await db()).transaction(['docs', 'pages'], 'readwrite')
  await Promise.all([tx.objectStore('docs').clear(), tx.objectStore('pages').clear(), tx.done])
}

/**
 * Takes a page out of its document. `restorePage` brings it back, `forgetPage` makes it final.
 * Only the last page can come back. The only page of a document is not removed: delete the document.
 */
export async function removePage(docId: string, pageId: string) {
  const tx = (await db()).transaction(['docs', 'pages'], 'readwrite')
  const doc = await tx.objectStore('docs').get(docId)
  const index = doc?.pageIds.indexOf(pageId) ?? -1
  if (doc && index >= 0 && doc.pageIds.length > 1) {
    if (doc.deletedPage) await tx.objectStore('pages').delete(doc.deletedPage.id)
    const now = Date.now()
    await tx.objectStore('docs').put({
      ...doc,
      pageIds: doc.pageIds.filter((p) => p !== pageId),
      deletedPage: { id: pageId, index, at: now },
      updatedAt: now,
    })
  }
  await tx.done
}

export async function restorePage(docId: string) {
  const tx = (await db()).transaction('docs', 'readwrite')
  const doc = await tx.store.get(docId)
  if (doc?.deletedPage) {
    const { id, index } = doc.deletedPage
    const pageIds = [...doc.pageIds.slice(0, index), id, ...doc.pageIds.slice(index)]
    await tx.store.put({ ...doc, pageIds, deletedPage: undefined, updatedAt: Date.now() })
  }
  await tx.done
}

export async function forgetPage(docId: string) {
  const tx = (await db()).transaction(['docs', 'pages'], 'readwrite')
  const doc = await tx.objectStore('docs').get(docId)
  if (doc?.deletedPage) {
    await tx.objectStore('pages').delete(doc.deletedPage.id)
    await tx.objectStore('docs').put({ ...doc, deletedPage: undefined })
  }
  await tx.done
}

function defaultName(time: number) {
  const date = new Intl.DateTimeFormat('id', { day: 'numeric', month: 'short', year: 'numeric' })
  const clock = new Intl.DateTimeFormat('id', { hour: '2-digit', minute: '2-digit' })
  return `Scan ${date.format(time)} ${clock.format(time)}`
}
