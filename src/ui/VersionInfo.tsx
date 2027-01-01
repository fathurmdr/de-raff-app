import { useEffect } from 'react'
import { checkForUpdate, useUpdate, type UpdateStatus } from '../lib/update'

const TEXT: Partial<Record<UpdateStatus, string>> = {
  checking: 'Lagi ngecek',
  downloading: 'Lagi download versi baru',
  ready: 'Versi baru siap dipakai',
  latest: 'Udah versi terbaru',
  failed: 'Gagal ngecek. Coba lagi pas internetnya lancar.',
}

const date = new Intl.DateTimeFormat('id', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Which version is open, and a way to look for a newer one. */
export function VersionInfo() {
  const { status, apply } = useUpdate()
  useEffect(() => void checkForUpdate(), [])
  return (
    <div className="version">
      <span>
        Versi {date.format(new Date(__VERSION__.date))} ({__VERSION__.commit})
      </span>
      <button
        className="pill"
        disabled={status === 'checking' || status === 'downloading'}
        onClick={() => (status === 'ready' ? apply() : void checkForUpdate(true))}
      >
        {status === 'ready' ? 'Perbarui' : 'Cek versi baru'}
      </button>
      <span role="status">{TEXT[status]}</span>
    </div>
  )
}
