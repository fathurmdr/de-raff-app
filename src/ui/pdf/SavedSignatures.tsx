import { PenLine, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { deleteSignature, listSignatures, type SavedSignature } from '../../lib/signatures'
import { BlobImage, Sheet } from '../common'

/** Empty until they are read, and when the browser keeps no data. */
export function useSavedSignatures() {
  const [saved, setSaved] = useState<SavedSignature[]>([])
  const reload = useCallback(() => listSignatures().then(setSaved, console.error), [])
  useEffect(() => void reload(), [reload])
  return { saved, reload }
}

export function SavedSignatures(props: {
  saved: SavedSignature[]
  /** Without it, the list is only for deleting. */
  onPick?: (signature: SavedSignature) => void
  onNew?: () => void
  onChange: () => void
  onClose: () => void
}) {
  const { saved, onPick, onNew, onChange, onClose } = props
  const [asking, setAsking] = useState<string>()
  return (
    <Sheet title="Tanda tangan tersimpan" onClose={onClose}>
      {!saved.length && <p>Belum ada tanda tangan tersimpan.</p>}
      <ul className="sheet-list">
        {saved.map((s, i) => (
          <li key={s.id} className="saved-signature">
            {onPick ? (
              <button className="ink-card" aria-label={`Pakai tanda tangan ${i + 1}`} onClick={() => onPick(s)}>
                <BlobImage blob={s.image} alt="" />
              </button>
            ) : (
              <span className="ink-card">
                <BlobImage blob={s.image} alt={`Tanda tangan ${i + 1}`} />
              </span>
            )}
            {asking === s.id ? (
              <button
                className="button danger"
                autoFocus
                onBlur={() => setAsking(undefined)}
                onClick={() => void deleteSignature(s.id).then(onChange, console.error)}
              >
                Hapus
              </button>
            ) : (
              <button className="icon-button" aria-label={`Hapus tanda tangan ${i + 1}`} onClick={() => setAsking(s.id)}>
                <Trash2 />
              </button>
            )}
          </li>
        ))}
      </ul>
      {onNew && (
        <button className="button" onClick={onNew}>
          <PenLine aria-hidden /> Buat baru
        </button>
      )}
    </Sheet>
  )
}
