import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

/** Signatures the user chose to keep. On this device only, and apart from the scans. */
export interface SavedSignature {
  id: string
  createdAt: number
  /** PNG with a transparent background. */
  image: Blob
}

interface Schema extends DBSchema {
  signatures: { key: string; value: SavedSignature }
}

let connection: Promise<IDBPDatabase<Schema>> | null = null
const db = () =>
  (connection ??= openDB<Schema>('de-raff-signatures', 1, {
    upgrade(d) {
      d.createObjectStore('signatures', { keyPath: 'id' })
    },
  }).catch((e) => {
    connection = null
    throw e
  }))

/** Newest first. */
export const listSignatures = async () =>
  (await (await db()).getAll('signatures')).sort((a, b) => b.createdAt - a.createdAt)

export async function saveSignature(image: Blob) {
  await (await db()).put('signatures', { id: crypto.randomUUID(), createdAt: Date.now(), image })
  // Ask the browser not to clear it when the device runs low on space.
  void navigator.storage?.persist?.()
}

export const deleteSignature = async (id: string) => (await db()).delete('signatures', id)
