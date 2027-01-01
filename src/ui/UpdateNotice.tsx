import { useState } from 'react'

/** Offers a new version of the app. Shown on the home page only, so it never cuts off a scan. */
export function UpdateNotice({ onUpdate }: { onUpdate: () => void }) {
  const [state, setState] = useState<'open' | 'busy' | 'later'>('open')
  if (state === 'later') return null
  return (
    <div className="update" role="status">
      <strong>Versi baru tersedia</strong>
      <button className="pill" onClick={() => setState('later')}>
        Nanti
      </button>
      <button
        className="pill primary"
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy')
          onUpdate()
        }}
      >
        Perbarui
      </button>
    </div>
  )
}
