import type { ModelFile } from './model'

const CACHE = 'de-raff-model'

/** True when every file is on the device, so the model works offline. */
export async function hasFiles(files: ModelFile[], cacheName = CACHE): Promise<boolean> {
  const cache = await caches.open(cacheName)
  const found = await Promise.all(files.map((f) => cache.match(f.url)))
  return found.every(Boolean)
}

/** How much of the files is not on the device yet. Also counts what another model brought in. */
export async function missingBytes(files: ModelFile[], cacheName = CACHE): Promise<number> {
  const found = await Promise.all(files.map((f) => findFile(f.url, cacheName)))
  return files.reduce((sum, f, i) => sum + (found[i] ? 0 : f.bytes), 0)
}

// Models share the large runtime file, so look in their caches too before downloading it again.
const findFile = async (url: string, cacheName: string) =>
  (await (await caches.open(cacheName)).match(url)) ?? (await caches.match(url))

/** Loads the files from the device, downloading what is missing. */
export async function fetchFiles(
  files: ModelFile[],
  onProgress: (fraction: number) => void,
  cacheName = CACHE,
): Promise<ArrayBuffer[]> {
  const cache = await caches.open(cacheName)
  // File names contain a hash, so files of an older model are simply no longer listed.
  const wanted = new Set(files.map((f) => new URL(f.url, self.location.href).href))
  for (const old of await cache.keys()) if (!wanted.has(old.url)) await cache.delete(old)

  const total = files.reduce((sum, f) => sum + f.bytes, 0)
  let loaded = 0
  const result: ArrayBuffer[] = []
  for (const file of files) {
    const stored = await findFile(file.url, cacheName)
    if (stored) {
      loaded += file.bytes
      // Keep a copy here, because the other model may be removed one day.
      if (!(await cache.match(file.url))) await cache.put(file.url, stored.clone()).catch(console.error)
      result.push(await stored.arrayBuffer())
      continue
    }
    const response = await fetch(file.url)
    if (!response.ok || !response.body) throw new Error(`${file.url}: ${response.status}`)
    const chunks: Uint8Array<ArrayBuffer>[] = []
    const reader = response.body.getReader()
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      chunks.push(part.value)
      loaded += part.value.byteLength
      onProgress(Math.min(1, loaded / total))
    }
    const blob = new Blob(chunks)
    // The page still works when storage is full. It just downloads again next time.
    const type = response.headers.get('content-type') ?? 'application/octet-stream'
    await cache.put(file.url, new Response(blob, { headers: { 'content-type': type } })).catch(console.error)
    result.push(await blob.arrayBuffer())
  }
  return result
}
