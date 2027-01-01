import { useEffect, useRef, useSyncExternalStore } from 'react'

/** Hash routes, so the phone's back button works and any static host can serve the app. */
export type Route =
  | { screen: 'home' }
  | { screen: 'camera'; docId?: string }
  | { screen: 'qr' }
  | { screen: 'text' }
  | { screen: 'doc'; docId: string }
  | { screen: 'edit'; pageId: string; step: 'crop' | 'filter' }
  | { screen: 'pdf'; tool?: string }

export function parse(hash: string): Route {
  const [screen, id, step] = hash.replace(/^#\/?/, '').split('/')
  if (screen === 'camera') return { screen, docId: id || undefined }
  if (screen === 'qr' || screen === 'text') return { screen }
  if (screen === 'doc' && id) return { screen, docId: id }
  if (screen === 'edit' && id) return { screen, pageId: id, step: step === 'crop' ? 'crop' : 'filter' }
  if (screen === 'pdf') return { screen, tool: id || undefined }
  return { screen: 'home' }
}

function toHash(route: Route): string {
  switch (route.screen) {
    case 'home':
      return '#/'
    case 'camera':
      return `#/camera${route.docId ? `/${route.docId}` : ''}`
    case 'qr':
    case 'text':
      return `#/${route.screen}`
    case 'doc':
      return `#/doc/${route.docId}`
    case 'edit':
      return `#/edit/${route.pageId}/${route.step}`
    case 'pdf':
      return `#/pdf${route.tool ? `/${route.tool}` : ''}`
  }
}

const changed = () => window.dispatchEvent(new PopStateEvent('popstate'))

/** Entries this app pushed. Going back past the first one would leave the app. */
const depth = () => (history.state as { depth?: number } | null)?.depth ?? 0

export function go(route: Route, options: { replace?: boolean } = {}) {
  if (options.replace) history.replaceState({ depth: depth() }, '', toHash(route))
  else history.pushState({ depth: depth() + 1 }, '', toHash(route))
  changed()
}

/** Goes back, or to `fallback` when the app was opened right on this screen. */
export function back(fallback: Route) {
  if (depth() > 0) history.back()
  else go(fallback, { replace: true })
}

/**
 * Something that covers a screen, such as a result, gets a history entry with the same address.
 * The phone's back button then closes that and not the screen below, where the work would be lost.
 */
const layer = () => (history.state as { layer?: number } | null)?.layer ?? 0

// After a reload nothing covers the screen anymore.
if (typeof history !== 'undefined' && layer()) history.go(-layer())

/** `level` is 1 on top of a screen, 2 on top of that. Returns what closes it. */
export function useLayer(level: number, onClose: () => void) {
  const closed = useRef(onClose)
  useEffect(() => {
    closed.current = onClose
  })
  useEffect(() => {
    if (layer() < level) history.pushState({ depth: depth() + 1, layer: level }, '')
    const listener = () => layer() < level && closed.current()
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [level])
  return () => {
    if (layer() >= level) history.back()
  }
}

/** Closes all layers, and shows `route` in place of the screen below them. */
export function leaveLayers(route: Route) {
  const count = layer()
  if (!count) return go(route, { replace: true })
  window.addEventListener('popstate', () => go(route, { replace: true }), { once: true })
  history.go(-count)
}

const subscribe = (listener: () => void) => {
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}

export function useRoute(): Route {
  return parse(useSyncExternalStore(subscribe, () => location.hash))
}
