// Runs inside the service worker, see vite.config.ts.
//
// The first releases could not ask for an update. Their new version waited until every tab
// and the installed app were closed, which on a phone may never happen. When this version
// finds one of those still in charge, it takes over by itself and reloads the open pages.
// Later releases show a notice instead, so for them nothing happens here.
// Scans are in IndexedDB, which none of this touches.
let replacesLegacy = false

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (!self.registration.active) return
      for (const name of await caches.keys()) {
        if (!name.includes('precache')) continue
        const files = await (await caches.open(name)).keys()
        // Only the first releases shipped this file.
        if (files.some((file) => new URL(file.url).pathname === '/registerSW.js')) replacesLegacy = true
      }
      if (replacesLegacy) await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  if (!replacesLegacy) return
  event.waitUntil(
    (async () => {
      await self.clients.claim()
      const pages = await self.clients.matchAll({ type: 'window' })
      // Not awaited: a page only loads once this worker has finished activating.
      for (const page of pages) page.navigate(page.url).catch(() => {})
    })(),
  )
})
