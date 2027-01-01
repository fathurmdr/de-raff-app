import { useSyncExternalStore } from 'react'

/** Only the small sw.js is fetched to find out, so looking often is cheap. This just stops bursts. */
const MIN_GAP = 5_000
const WHILE_OPEN = 5 * 60_000

/** `latest` and `failed` are only used for a check the user asked for. */
export type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'latest' | 'failed'

let status: UpdateStatus = 'idle'
let registration: ServiceWorkerRegistration | undefined
let lastCheck = 0
const listeners = new Set<() => void>()

function set(next: UpdateStatus) {
  status = next
  for (const listener of listeners) listener()
}

/** Picks up a new version that is on its way or already waiting. */
function look() {
  // Without an active worker this is the very first install, not an update.
  if (!registration?.active) return
  const { installing, waiting } = registration
  if (installing) {
    set('downloading')
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed') look()
      else if (installing.state === 'redundant' && status === 'downloading') set('failed')
    })
  } else if (waiting) set('ready')
}

/** Looks for a new version. Quiet unless the user asked for it. */
export async function checkForUpdate(asked = false) {
  if (!registration || (!asked && Date.now() - lastCheck < MIN_GAP)) return
  lastCheck = Date.now()
  if (asked && status !== 'ready') set('checking')
  try {
    await registration.update()
    look()
    if (status === 'checking') set('latest')
  } catch {
    // Offline, most likely. The next check will do.
    if (status === 'checking') set('failed')
  }
}

/** Switches to the version that is waiting, and reloads. */
function apply() {
  const waiting = registration?.waiting
  // Another tab may have switched already. Then all that is left is to reload.
  if (!waiting) return location.reload()
  waiting.addEventListener('statechange', () => waiting.state === 'activated' && location.reload())
  waiting.postMessage({ type: 'SKIP_WAITING' })
}

/**
 * Registers the service worker, which makes the app work offline, and watches for a new
 * version. A new version is downloaded in the background and then waits. It takes over
 * when the user says so, or right when the app is opened the next time.
 */
export function startUpdates() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').then((r) => {
    registration = r
    lastCheck = Date.now()
    // Downloaded earlier, and the app has only just opened: nothing to interrupt yet.
    if (r.waiting && r.active) return apply()
    r.addEventListener('updatefound', look)
    look()
  }, console.error)

  // Phones bring an app back from the background without loading it again, sometimes for
  // days, and the browser only checks on a load. So check whenever it comes back.
  const check = () => document.visibilityState === 'visible' && void checkForUpdate()
  document.addEventListener('visibilitychange', check)
  addEventListener('focus', check)
  addEventListener('pageshow', check)
  addEventListener('online', check)
  setInterval(check, WHILE_OPEN)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useUpdate() {
  const current = useSyncExternalStore(subscribe, () => status)
  return { status: current, ready: current === 'ready', apply }
}
