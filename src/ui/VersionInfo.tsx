import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { checkForUpdate, useUpdate, type Found } from '../lib/update'

/** Nothing for `ready`: the notice at the top says it then. */
const TEXT: Partial<Record<Found, string>> = {
  downloading: 'Mengunduh versi baru',
  latest: 'Sudah versi terbaru',
  failed: 'Gagal memeriksa. Cek koneksi internet.',
}

/** Which version is open, and a way to look for a newer one. */
export function VersionInfo() {
  const { status } = useUpdate()
  const [spinning, setSpinning] = useState(false)
  // The download can be done before its message is gone.
  const outdated = (found: Found) => found === 'downloading' && status === 'ready'
  const [toast, setToast] = useState<{ id: number; found: Found }>()

  async function check() {
    setSpinning(true)
    // Without a moment of turning it looks as if the tap did nothing.
    const [found] = await Promise.all([checkForUpdate(), new Promise((resolve) => setTimeout(resolve, 600))])
    setSpinning(false)
    setToast(TEXT[found] ? { id: Date.now(), found } : undefined)
  }

  return (
    <div className="version">
      <span title={__VERSION__.commit}>v{__VERSION__.name}</span>
      <button
        className="icon-button"
        aria-label="Cek versi baru"
        disabled={spinning}
        data-busy={spinning || status === 'downloading'}
        onClick={() => void check()}
      >
        <RefreshCw size={18} aria-hidden />
      </button>
      <div role="status">
        {toast && !outdated(toast.found) && (
          <span key={toast.id} className="toast" onAnimationEnd={() => setToast(undefined)}>
            {TEXT[toast.found]}
          </span>
        )}
      </div>
    </div>
  )
}
