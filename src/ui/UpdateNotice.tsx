import { useState } from 'react'
import { dismissUpdate } from '../lib/update'

const TEXT = {
  offered: 'Versi baru tersedia',
  busy: 'Memperbarui',
  failed: 'Gagal memperbarui. Cek koneksi internet.',
}

/** Offers a new version of the app. Shown on the home page only, so it never cuts off a scan. */
export function UpdateNotice({ onUpdate }: { onUpdate: () => Promise<boolean> }) {
  const [state, setState] = useState<'offered' | 'busy' | 'failed'>('offered')
  return (
    <div className="update" role="status">
      <strong>{TEXT[state]}</strong>
      <button className="pill" onClick={dismissUpdate}>
        Nanti
      </button>
      <button
        className="pill primary"
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy')
          void onUpdate().then((done) => setState(done ? 'offered' : 'failed'))
        }}
      >
        Perbarui
      </button>
    </div>
  )
}
