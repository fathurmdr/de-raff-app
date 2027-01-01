import { useEffect, useState } from 'react'

const CHECK_EVERY = 60 * 60 * 1000

/**
 * Registers the service worker, which makes the app work offline, and watches for a new
 * version. A new version is downloaded in the background and then waits. It takes over
 * when the user says so, or right when the app is opened the next time.
 */
/** Switches to the waiting version and reloads. */
function activate(waiting: ServiceWorker) {
  const reload = () => location.reload()
  // Another tab may have switched already. Then all that is left is to reload.
  if (waiting.state === 'activated') return reload()
  waiting.addEventListener('statechange', () => waiting.state === 'activated' && reload())
  waiting.postMessage({ type: 'SKIP_WAITING' })
}

export function useUpdate(): { ready: boolean; apply: () => void } {
  const [waiting, setWaiting] = useState<ServiceWorker>()

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    let registration: ServiceWorkerRegistration | undefined
    let lastCheck = Date.now()
    let stopped = false

    const look = () => {
      if (stopped || !registration) return
      // Without an active worker this is the very first install, not an update.
      if (registration.waiting && registration.active) setWaiting(registration.waiting)
      registration.installing?.addEventListener('statechange', look)
    }
    // An installed app can stay open for days, so also check when it comes back in view.
    const check = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck < CHECK_EVERY) return
      lastCheck = Date.now()
      // Fails when offline. The next check will do.
      registration?.update().catch(() => {})
    }

    navigator.serviceWorker.register('/sw.js').then((r) => {
      registration = r
      // Downloaded earlier, and the app has only just opened: nothing to interrupt yet.
      if (r.waiting && r.active) return activate(r.waiting)
      r.addEventListener('updatefound', look)
      look()
    }, console.error)
    document.addEventListener('visibilitychange', check)
    return () => {
      stopped = true
      registration?.removeEventListener('updatefound', look)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  return {
    ready: waiting !== undefined,
    apply: () => waiting && activate(waiting),
  }
}
