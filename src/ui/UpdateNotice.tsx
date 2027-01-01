import { useState } from 'react'
import { dismissUpdate } from '../lib/update'

/** Offers a new version of the app. Shown on the home page only, so it never cuts off a scan. */
export function UpdateNotice({ onUpdate }: { onUpdate: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="update" role="status">
      <strong>Versi baru tersedia</strong>
      <button className="pill" onClick={dismissUpdate}>
        Nanti
      </button>
      <button
        className="pill primary"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void onUpdate().then(() => setBusy(false))
        }}
      >
        Perbarui
      </button>
    </div>
  )
}
