import { useSyncExternalStore } from 'react'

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

const subscribe = (listener: () => void) => {
  window.addEventListener('popstate', listener)
  return () => window.removeEventListener('popstate', listener)
}

export function useRoute(): Route {
  return parse(useSyncExternalStore(subscribe, () => location.hash))
}
