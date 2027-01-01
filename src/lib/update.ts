import { useSyncExternalStore } from 'react'

/** Only the small sw.js is fetched to find out, so looking often is cheap. This just stops bursts. */
const MIN_GAP = 5_000
const WHILE_OPEN = 5 * 60_000

export type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'ready'
/** What a check found out. */
export type Found = 'latest' | 'downloading' | 'ready' | 'failed'

let status: UpdateStatus = 'idle'
let registration: ServiceWorkerRegistration | undefined
let lastCheck = 0
/** The new version, and the one the user said no to for now. */
let found: ServiceWorker | undefined
let dismissed: ServiceWorker | undefined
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
      else if (installing.state === 'redundant' && status === 'downloading') set('idle')
    })
  } else if (waiting) {
    found = waiting
    set('ready')
  }
}

/** Looks for a new version, unless that was done only just now. */
async function checkQuietly() {
  if (!registration || Date.now() - lastCheck < MIN_GAP) return
  lastCheck = Date.now()
  // Fails when offline. The next check will do.
  await registration.update().then(look, () => {})
}

/** Looks for a new version because the user asked. Brings back a notice that was closed. */
export async function checkForUpdate(): Promise<Found> {
  dismissed = undefined
  if (!registration) return 'failed'
  lastCheck = Date.now()
  set(status === 'idle' ? 'checking' : status)
  try {
    await registration.update()
    look()
  } catch {
    // A version that was found earlier can still be installed.
    look()
    if (status === 'checking') {
      set('idle')
      return 'failed'
    }
  }
  if (status === 'checking') set('idle')
  return status === 'downloading' || status === 'ready' ? status : 'latest'
}

/** Closes the notice until the next start, a newer version, or a check by hand. */
export function dismissUpdate() {
  dismissed = found
  set(status)
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Switches to the version that is waiting, and reloads. Returns when that did not work out. */
async function apply() {
  const waiting = registration?.waiting
  // Another tab may have switched already. Then all that is left is to reload.
  if (!waiting) return location.reload()
  const reload = () => waiting.state === 'activated' && location.reload()
  waiting.addEventListener('statechange', reload)
  waiting.postMessage({ type: 'SKIP_WAITING' })
  await pause(5000)
  // The browser may still switch minutes from now. By then a reload would cut off a scan.
  if (waiting.state === 'installed') waiting.removeEventListener('statechange', reload)
  look()
}

/** Switches right after the app is opened, unless the user is already doing something. */
async function applyAtStart() {
  let touched = false
  const touch = () => (touched = true)
  addEventListener('pointerdown', touch, { once: true })
  addEventListener('keydown', touch, { once: true })
  // While the old version is still serving this page, the browser puts the switch off for minutes.
  if (document.readyState !== 'complete') {
    await new Promise((resolve) => addEventListener('load', resolve, { once: true }))
  }
  await pause(1000)
  if (touched) look()
  else await apply()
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
    r.addEventListener('updatefound', look)
    // Downloaded earlier, and the app has only just opened: nothing to interrupt yet.
    if (r.waiting && r.active) return void applyAtStart()
    look()
  }, console.error)

  // Phones bring an app back from the background without loading it again, sometimes for
  // days, and the browser only checks on a load. So check whenever it comes back.
  const check = () => document.visibilityState === 'visible' && void checkQuietly()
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

const isOffered = () => status === 'ready' && found !== dismissed

export function useUpdate() {
  const current = useSyncExternalStore(subscribe, () => status)
  const ready = useSyncExternalStore(subscribe, isOffered)
  return { status: current, ready, apply }
}
