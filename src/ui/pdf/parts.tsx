import { Download, FileText, FolderOpen, Share2, Wrench } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { buildPdf, download, fileName } from '../../lib/pdf'
import { go } from '../../lib/router'
import { getDoc, listDocs } from '../../lib/store'
import { closePdf, NeedsPassword, openPdf, pageImage, type OpenPdf } from '../../pdf/open'
import { WrongPassword } from '../../pdf/qpdf'
import { BlobImage, Sheet } from '../common'
import { handOver } from './carry'

const sizeFormat = new Intl.NumberFormat('id', { maximumFractionDigits: 1 })
export const fileSize = (bytes: number) =>
  bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${sizeFormat.format(bytes / 1_000_000)} MB`

/* ---------- Opening files ---------- */

interface Incoming {
  name: string
  file: Blob
}

/** Opens files one by one, and stops to ask for a password where one is needed. */
export function usePdfInput(onOpen: (pdf: OpenPdf) => void) {
  const [queue, setQueue] = useState<Incoming[]>([])
  const [asking, setAsking] = useState<{ wrong: boolean }>()
  const [error, setError] = useState<string>()
  const opened = useRef(onOpen)
  useEffect(() => {
    opened.current = onOpen
  })
  const current = queue[0]

  const attempt = useCallback(async (item: Incoming, password?: string) => {
    try {
      const pdf = await openPdf(item.file, item.name, password)
      setAsking(undefined)
      opened.current(pdf)
      setQueue((q) => q.slice(1))
    } catch (e) {
      if (e instanceof NeedsPassword) return setAsking({ wrong: e.wrong })
      if (e instanceof WrongPassword) return setAsking({ wrong: true })
      console.error(e)
      setError(`${item.name} nggak bisa dibuka. Filenya mungkin rusak atau bukan PDF.`)
      setQueue((q) => q.slice(1))
    }
  }, [])

  const started = useRef<Incoming>(undefined)
  useEffect(() => {
    if (!current || started.current === current) return
    started.current = current
    void attempt(current)
  }, [current, attempt])

  const add = useCallback((items: Incoming[]) => {
    setError(undefined)
    setQueue((q) => [...q, ...items])
  }, [])

  // A result sent here from another tool.
  useEffect(() => {
    const file = handOver.take()
    if (file) add([file])
  }, [add])

  const prompt = current && asking && (
    <PasswordPrompt
      key={current.name}
      name={current.name}
      wrong={asking.wrong}
      onSubmit={(password) => attempt(current, password)}
      onCancel={() => {
        setAsking(undefined)
        setQueue((q) => q.slice(1))
      }}
    />
  )
  return { add, error, setError, prompt, opening: Boolean(current) && !asking }
}

function PasswordPrompt(props: {
  name: string
  wrong: boolean
  onSubmit: (password: string) => Promise<void>
  onCancel: () => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Sheet title="File ini dikunci" onClose={props.onCancel}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const password = String(new FormData(e.currentTarget).get('password'))
          setBusy(true)
          void props.onSubmit(password).finally(() => setBusy(false))
        }}
      >
        <label className="field">
          Password buat {props.name}
          <input name="password" type="password" autoComplete="off" required autoFocus />
        </label>
        {props.wrong && (
          <p role="alert" className="error-text">
            Password-nya salah. Coba lagi.
          </p>
        )}
        <button className="button primary" disabled={busy}>
          Buka
        </button>
      </form>
    </Sheet>
  )
}

/** The first step of a tool: a PDF from the device, or a scan saved in the app. */
export function PickPdf({ input, multiple, hint }: { input: ReturnType<typeof usePdfInput>; multiple?: boolean; hint: string }) {
  return (
    <>
      <main className="content">
        <div className="empty">
          <FileText size={56} strokeWidth={1.25} aria-hidden />
          <p>{hint}</p>
          {input.opening && <p role="status">Membuka file</p>}
          {input.error && (
            <p role="alert" className="error-text">
              {input.error}
            </p>
          )}
        </div>
      </main>
      <footer className="bar">
        <PdfButtons input={input} multiple={multiple} main />
      </footer>
      {input.prompt}
    </>
  )
}

export function PdfButtons({
  input,
  multiple,
  main,
}: {
  input: ReturnType<typeof usePdfInput>
  multiple?: boolean
  main?: boolean
}) {
  const [scans, setScans] = useState(false)
  return (
    <>
      <button className={main ? 'button' : 'tool'} onClick={() => setScans(true)}>
        <FolderOpen aria-hidden /> {main ? 'Dari scan' : 'Scan'}
      </button>
      <label className={main ? 'button primary grow' : 'tool'}>
        <input
          type="file"
          accept="application/pdf,.pdf"
          multiple={multiple}
          className="visually-hidden"
          onChange={(e) => {
            input.add([...(e.target.files ?? [])].map((file) => ({ name: file.name, file })))
            e.target.value = ''
          }}
        />
        <FileText aria-hidden /> {main ? 'Pilih PDF' : 'PDF'}
      </label>
      {scans && <ScanSheet onPick={(file) => input.add([file])} onClose={() => setScans(false)} />}
    </>
  )
}

function ScanSheet({ onPick, onClose }: { onPick: (file: Incoming) => void; onClose: () => void }) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof listDocs>>>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    listDocs().then(setItems, () => setFailed(true))
  }, [])

  async function pick(id: string) {
    setBusy(true)
    try {
      const data = await getDoc(id)
      if (!data) throw new Error('Scan hilang')
      const file = await buildPdf(data.doc.name, data.pages, 'a4')
      onPick({ name: data.doc.name, file })
      onClose()
    } catch (e) {
      console.error(e)
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <Sheet title="Pilih scan" onClose={onClose}>
      {failed && <p role="alert" className="error-text">Scan-nya nggak bisa dibuka.</p>}
      {items?.length === 0 && <p>Belum ada dokumen hasil scan di perangkat ini.</p>}
      <ul className="sheet-list">
        {items?.map(({ doc, cover }) => (
          <li key={doc.id}>
            <button className="doc-row" disabled={busy} onClick={() => void pick(doc.id)}>
              <span className="doc-cover">
                <BlobImage blob={cover} alt="" />
              </span>
              <span className="doc-info">
                <strong>{doc.name}</strong>
                <span>{doc.pageIds.length} halaman</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

/** One open PDF, closed again when the tool is left. */
export function useSinglePdf() {
  const [pdf, setPdf] = useState<OpenPdf>()
  const input = usePdfInput(setPdf)
  useEffect(() => () => void (pdf && closePdf(pdf)), [pdf])
  return { pdf, input }
}

/* ---------- Showing pages ---------- */

// One page at a time: a phone can't hold many at once.
let drawing: Promise<unknown> = Promise.resolve()
const cache = new WeakMap<OpenPdf, Map<string, Blob>>()

export function usePageImage(pdf: OpenPdf, index: number, maxSide: number, wanted = true): Blob | undefined {
  const [, redraw] = useState(0)
  const key = `${index}/${maxSide}`
  const ready = cache.get(pdf)?.get(key)
  useEffect(() => {
    if (!wanted || cache.get(pdf)?.has(key)) return
    let stopped = false
    drawing = drawing.then(async () => {
      if (stopped || cache.get(pdf)?.has(key)) return
      try {
        const blob = await pageImage(pdf, index, maxSide)
        const known = cache.get(pdf) ?? new Map<string, Blob>()
        cache.set(pdf, known.set(key, blob))
        if (!stopped) redraw((n) => n + 1)
      } catch (e) {
        if (!stopped) console.error(e)
      }
    })
    return () => {
      stopped = true
    }
  }, [pdf, index, maxSide, key, wanted])
  return ready
}

/** Drawn once it scrolls into view. */
export function PageThumb({ pdf, index, turn = 0 }: { pdf: OpenPdf; index: number; turn?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true)
          watcher.disconnect()
        }
      },
      { rootMargin: '300px' },
    )
    watcher.observe(ref.current!)
    return () => watcher.disconnect()
  }, [])
  const image = usePageImage(pdf, index, 360, seen)
  return (
    <span ref={ref} className="page thumb" data-turn={turn || undefined}>
      <BlobImage blob={image} alt="" />
    </span>
  )
}

/* ---------- Running and results ---------- */

export interface Result {
  /** Without the extension. */
  name: string
  file: Blob
  note?: ReactNode
  kind?: 'pdf' | 'zip'
  /** The result opens only with a password, so it can't go to another tool as it is. */
  locked?: boolean
}

export function useRun() {
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [result, setResult] = useState<Result>()
  async function run(message: string, job: (say: (message: string) => void) => Promise<Result>) {
    setError(undefined)
    setBusy(message)
    try {
      setResult(await job(setBusy))
    } catch (e) {
      console.error(e)
      setError('Gagal diproses. Kalau filenya besar, tutup app lain dulu atau pecah PDF-nya, terus coba lagi.')
    } finally {
      setBusy(undefined)
    }
  }
  return { run, busy, error, result, clear: () => setResult(undefined) }
}

export const unlockedNote = 'File aslinya pakai password, tapi hasil ini nggak. Kunci lagi lewat tool Password kalau perlu.'

export function ResultSheet({ result, onClose }: { result: Result; onClose: () => void }) {
  const [name, setName] = useState(result.name)
  const [error, setError] = useState<string>()
  const zip = result.kind === 'zip'
  const file = new File([result.file], zip ? fileName(name).replace(/pdf$/, 'zip') : fileName(name), {
    type: zip ? 'application/zip' : 'application/pdf',
  })
  const canShare = Boolean(navigator.canShare?.({ files: [file] }))

  async function share() {
    try {
      await navigator.share({ files: [file] })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      console.error(e)
      setError('Nggak bisa dibagikan dari browser ini. Simpan dulu filenya.')
    }
  }

  return (
    <Sheet title="Sudah jadi" onClose={onClose}>
      <label className="field">
        Nama file
        <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} enterKeyHint="done" />
      </label>
      <p>{fileSize(file.size)}</p>
      {result.note && <p className="quiet">{result.note}</p>}
      {error && <p role="alert" className="error-text">{error}</p>}
      <div className="sheet-actions">
        {canShare && (
          <button className="button" onClick={() => void share()}>
            <Share2 aria-hidden /> Bagikan
          </button>
        )}
        <button className="button primary" onClick={() => download(file)}>
          <Download aria-hidden /> Simpan
        </button>
      </div>
      {!zip && !result.locked && (
        <button
          className="button"
          onClick={() => {
            handOver.give({ name: file.name.replace(/\.pdf$/, ''), file: result.file })
            go({ screen: 'pdf' }, { replace: true })
          }}
        >
          <Wrench aria-hidden /> Lanjut ke tool lain
        </button>
      )}
    </Sheet>
  )
}

export function Problem({ children }: { children?: ReactNode }) {
  return children ? (
    <p className="notice" role="alert">
      {children}
    </p>
  ) : null
}

/** One option out of a few, as large tappable rows. */
export function Options<T extends string>(props: {
  legend: string
  value: T
  options: { value: T; label: string; about?: string }[]
  onChange: (value: T) => void
}) {
  return (
    <fieldset className="choices" data-stacked={props.options.some((o) => o.about) || undefined}>
      <legend>{props.legend}</legend>
      {props.options.map(({ value, label, about }) => (
        <label key={value}>
          <input
            type="radio"
            name={props.legend}
            checked={props.value === value}
            onChange={() => props.onChange(value)}
          />
          <span>
            {label}
            {about && <small>{about}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

export function SafeSwitch({ on, onChange, children }: { on: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <label className="switch">
      <span>
        <strong>Mode Aman</strong>
        <small>{children}</small>
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

export const today = () =>
  new Intl.DateTimeFormat('id', { day: 'numeric', month: 'short', year: 'numeric' }).format(Date.now())
