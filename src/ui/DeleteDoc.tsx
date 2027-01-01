import { EllipsisVertical, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { deleteDoc, markDeleted, UNDO_MS, type Doc } from '../lib/store'

/** Deletes one document at a time, with a few seconds to change your mind. */
export function useDelete(reload: () => Promise<void>) {
  const [last, setLast] = useState<{ doc: Doc; failed?: boolean }>()
  const pending = useRef<{ id: string; timer: number }>(undefined)

  /** Makes the last deletion final. */
  const finish = useCallback(() => {
    if (!pending.current) return
    const { id, timer } = pending.current
    pending.current = undefined
    clearTimeout(timer)
    setLast(undefined)
    // When this fails the document stays hidden, and the next start tries again.
    deleteDoc(id).catch(console.error)
  }, [])
  // Leaving the home page takes the undo button away, so then it is final too.
  useEffect(() => finish, [finish])

  async function remove(doc: Doc) {
    finish()
    try {
      await markDeleted(doc.id, true)
      pending.current = { id: doc.id, timer: window.setTimeout(finish, UNDO_MS) }
      setLast({ doc })
    } catch (e) {
      console.error(e)
      setLast({ doc, failed: true })
    }
    await reload()
  }

  async function undo() {
    if (!pending.current) return
    const { id, timer } = pending.current
    pending.current = undefined
    clearTimeout(timer)
    setLast(undefined)
    await markDeleted(id, false).catch(console.error)
    await reload()
  }

  /** For when every document is gone anyway. */
  function forget() {
    clearTimeout(pending.current?.timer)
    pending.current = undefined
    setLast(undefined)
  }

  return { last, remove, undo, forget }
}

export function UndoDelete({ deletion: { last, undo, forget } }: { deletion: ReturnType<typeof useDelete> }) {
  return (
    <div role="status">
      {last && (
        // A new key, so the entrance plays again for the next document.
        <div className="undo" key={last.doc.id}>
          <span>{last.failed ? `"${last.doc.name}" gagal dihapus` : `"${last.doc.name}" dihapus`}</span>
          <button className="pill" onClick={() => (last.failed ? forget() : void undo())}>
            {last.failed ? 'Tutup' : 'Urungkan'}
          </button>
        </div>
      )}
    </div>
  )
}

/** The three dots on a document. */
export function DocMenu({ name, onDelete }: { name: string; onDelete: () => void }) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  function place() {
    const at = button.current!.getBoundingClientRect()
    const { style } = menu.current!
    style.right = `${document.documentElement.clientWidth - at.right + 4}px`
    // Above the button when there is no room below it.
    const below = at.bottom + 72 < innerHeight
    style.top = below ? `${at.bottom - 4}px` : 'auto'
    style.bottom = below ? 'auto' : `${innerHeight - at.top - 4}px`
  }

  // The list moves away from under an open menu when it scrolls.
  useEffect(() => {
    const close = () => menu.current?.matches(':popover-open') && menu.current.hidePopover()
    addEventListener('scroll', close, { capture: true, passive: true })
    return () => removeEventListener('scroll', close, { capture: true })
  }, [])

  return (
    <>
      <button
        ref={button}
        className="icon-button doc-more"
        aria-label={`Menu ${name}`}
        popoverTarget={id}
        onClick={place}
      >
        <EllipsisVertical />
      </button>
      <div ref={menu} id={id} popover="auto" className="menu">
        <button
          onClick={() => {
            menu.current?.hidePopover()
            onDelete()
          }}
        >
          <Trash2 aria-hidden /> Hapus
        </button>
      </div>
    </>
  )
}
