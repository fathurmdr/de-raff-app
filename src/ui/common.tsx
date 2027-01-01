import { LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPage } from '../lib/pages'
import { go } from '../lib/router'

const urls = new Map<Blob, { url: string; users: number }>()

/**
 * An object URL for a blob that is released when it is no longer shown. A blob that moves from
 * one screen to the next keeps its URL, so the browser can show it again without a blank frame.
 */
export function useBlobUrl(blob: Blob | undefined): string | undefined {
  const [made, setMade] = useState<{ blob: Blob; url: string } | undefined>(() => {
    const known = blob && urls.get(blob)
    return known && { blob, url: known.url }
  })
  useEffect(() => {
    if (!blob) return
    const entry = urls.get(blob) ?? { url: URL.createObjectURL(blob), users: 0 }
    entry.users++
    urls.set(blob, entry)
    setMade({ blob, url: entry.url })
    return () => {
      entry.users--
      // The next screen may be about to use it.
      setTimeout(() => {
        if (entry.users > 0 || urls.get(blob) !== entry) return
        urls.delete(blob)
        URL.revokeObjectURL(entry.url)
      }, 1000)
    }
  }, [blob])
  // Right after a change, `made` still holds the old and already released URL.
  return made && made.blob === blob ? made.url : undefined
}

export function BlobImage({ blob, alt, className }: { blob?: Blob; alt: string; className?: string }) {
  const url = useBlobUrl(blob)
  // A new blob has no URL yet on its first render. Staying on the old picture until then keeps
  // the element in place, and the browser shows the old picture until the new one has loaded.
  const last = useRef<string>(undefined)
  useEffect(() => {
    if (url || !blob) last.current = url
  }, [url, blob])
  const src = url ?? (blob && last.current)
  return src ? <img src={src} alt={alt} className={className} decoding="sync" /> : null
}

export function Busy({ children }: { children: ReactNode }) {
  return (
    <div className="busy" role="status">
      <LoaderCircle className="spin" aria-hidden />
      {children}
    </div>
  )
}

/** A panel that slides up from the bottom. Closes on Escape or a tap outside. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
    >
      <div className="sheet-body">
        <h2>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}

/**
 * Adds photos picked from the gallery. One photo opens the editor so its corners can be
 * checked. Several photos go straight into the document.
 */
export function useImport(docId?: string) {
  const [progress, setProgress] = useState<string>()
  const [error, setError] = useState<string>()

  async function importFiles(files: File[], options: { replace?: boolean } = {}) {
    if (!files.length) return
    setError(undefined)
    let target = docId
    let lastPage: string | undefined
    let failed = 0
    for (const [i, file] of files.entries()) {
      setProgress(files.length > 1 ? `Memproses foto ${i + 1} dari ${files.length}` : 'Memproses foto')
      try {
        const page = await createPage(file, target)
        target = page.docId
        lastPage = page.id
      } catch (e) {
        console.error(e)
        failed++
      }
    }
    setProgress(undefined)
    if (failed) {
      setError(
        failed === files.length
          ? 'Foto nggak bisa dibuka. Coba pakai JPG atau PNG.'
          : `${failed} dari ${files.length} foto nggak bisa dibuka. Sisanya sudah masuk.`,
      )
      if (failed === files.length || docId) return
    }
    if (files.length === 1 && lastPage) go({ screen: 'edit', pageId: lastPage, step: 'crop' }, options)
    else if (target && target !== docId) go({ screen: 'doc', docId: target }, options)
    else if (target && options.replace) go({ screen: 'doc', docId: target }, options)
  }

  return { progress, error, setError, importFiles }
}

export function FileButton({
  onFiles,
  className,
  children,
  capture,
  single,
  label,
}: {
  onFiles: (files: File[]) => void
  className?: string
  children: ReactNode
  /** Opens the phone's own camera app instead of the gallery. */
  capture?: boolean
  single?: boolean
  label?: string
}) {
  return (
    <label className={className}>
      <input
        type="file"
        accept="image/*"
        aria-label={label}
        className="visually-hidden"
        multiple={!capture && !single}
        capture={capture ? 'environment' : undefined}
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      {children}
    </label>
  )
}

/** Copies text. `copied` holds a short message right after, to show on the button. */
export function useCopy() {
  const [copied, setCopied] = useState<string>()
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(undefined), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied('Tersalin')
    } catch (e) {
      console.error(e)
      setCopied('Gagal disalin')
    }
  }
  return { copied, copy }
}
