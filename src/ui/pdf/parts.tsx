import { zip } from 'fflate'
import { FileText, FolderOpen } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { buildPdf, fileName } from '../../lib/pdf'
import { getDoc, listDocs } from '../../lib/store'
import { closePdf, NeedsPassword, openPdf, pageImage, type OpenPdf } from '../../pdf/open'
import type { Format } from '../../pdf/pictures'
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
  /** Open, but waiting for a yes, because its seal won't survive. */
  const [sealed, setSealed] = useState<OpenPdf>()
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
      const { hasSeal } = await import('../../pdf/seal')
      if (await hasSeal(item.file)) return setSealed(pdf)
      opened.current(pdf)
      setQueue((q) => q.slice(1))
    } catch (e) {
      if (e instanceof NeedsPassword) return setAsking({ wrong: e.wrong })
      if (e instanceof WrongPassword) return setAsking({ wrong: true })
      console.error(e)
      setError(`${item.name} tidak bisa dibuka. File mungkin rusak atau bukan PDF.`)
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

  function answer(yes: boolean) {
    setSealed(undefined)
    if (yes) opened.current(sealed!)
    else closePdf(sealed!)
    setQueue((q) => q.slice(1))
  }

  const prompt = sealed ? (
    <Sheet title="PDF ini punya segel digital" onClose={() => answer(false)}>
      <p>
        {sealed.name}.pdf berisi segel, misalnya e-meterai atau tanda tangan digital. Segel itu tidak berlaku lagi di hasil
        yang dibuat di sini. File aslinya tidak berubah.
      </p>
      <button className="button primary" onClick={() => answer(true)}>
        Tetap lanjut
      </button>
      <button className="button" onClick={() => answer(false)}>
        Batal
      </button>
    </Sheet>
  ) : current && asking && (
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
  return { add, error, setError, prompt, opening: Boolean(current) && !asking && !sealed }
}

function PasswordPrompt(props: {
  name: string
  wrong: boolean
  onSubmit: (password: string) => Promise<void>
  onCancel: () => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Sheet title="File ini terkunci" onClose={props.onCancel}>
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
          Password untuk {props.name}
          <input name="password" type="password" autoComplete="off" required autoFocus />
        </label>
        {props.wrong && (
          <p role="alert" className="error-text">
            Password salah. Coba lagi.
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
export function PickPdf({
  input,
  multiple,
  hint,
  children,
}: {
  input: ReturnType<typeof usePdfInput>
  multiple?: boolean
  hint: string
  children?: ReactNode
}) {
  return (
    <>
      <main className="content">
        <div className="empty">
          <FileText size={56} strokeWidth={1.25} aria-hidden />
          <p>{hint}</p>
          {children}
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
        <FolderOpen aria-hidden /> {main ? 'Hasil scan' : 'Scan'}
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
      {failed && <p role="alert" className="error-text">Hasil scan tidak bisa dibuka.</p>}
      {items?.length === 0 && <p>Belum ada hasil scan.</p>}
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

/** Large pictures that are kept. Far more than are on the screen at once. */
const KEPT = 24
const isLarge = (key: string) => Number(key.split('/')[1]) >= 1000

/** The ones used longest ago are dropped, or a thick PDF would fill the phone. */
function keep(pdf: OpenPdf, key: string, blob: Blob) {
  const known = cache.get(pdf) ?? new Map<string, Blob>()
  cache.set(pdf, known)
  known.delete(key)
  known.set(key, blob)
  const large = [...known.keys()].filter(isLarge)
  for (const old of large.slice(0, -KEPT)) known.delete(old)
}

export function usePageImage(pdf: OpenPdf, index: number, maxSide: number, wanted = true): Blob | undefined {
  const [, redraw] = useState(0)
  const key = `${index}/${maxSide}`
  const ready = cache.get(pdf)?.get(key)
  useEffect(() => {
    if (!wanted) return
    const made = cache.get(pdf)?.get(key)
    if (made) return keep(pdf, key, made)
    let stopped = false
    drawing = drawing.then(async () => {
      if (stopped || cache.get(pdf)?.has(key)) return
      try {
        const blob = await pageImage(pdf, index, maxSide)
        keep(pdf, key, blob)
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
  /** Without `parts`. A PDF when left out. */
  format?: 'pdf' | Format
  /** One line that is always in view. The file size when left out. */
  summary?: string
  /** Something that didn't work out as asked. Always in view too. */
  warning?: ReactNode
  note?: ReactNode
  /** The result opens only with this, so it can't go to another tool as it is. */
  password?: string
  /** The files inside, when `file` is a ZIP. */
  parts?: Part[]
  /** Like `note`, for a single file from `parts`. */
  partNote?: ReactNode
}

export interface Part extends Pick<Result, 'name' | 'file' | 'format'> {
  summary: string
  cover: ReactNode
}

/** Everything in here is packed already, so the ZIP only bundles it. */
export async function zipFiles(parts: Pick<Part, 'name' | 'file' | 'format'>[]): Promise<Blob> {
  const files: Record<string, Uint8Array> = {}
  for (const { name, file, format } of parts) files[fileName(name, format)] = new Uint8Array(await file.arrayBuffer())
  const packed = await new Promise<Uint8Array>((resolve, reject) =>
    zip(files, { level: 0 }, (e, data) => (e ? reject(e) : resolve(data))),
  )
  return new Blob([packed as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}

export function useRun() {
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [result, setResult] = useState<Result>()
  /** A job that needs to ask something first gives no result. */
  async function run(message: string, job: (say: (message: string) => void) => Promise<Result | undefined>) {
    setError(undefined)
    setBusy(message)
    try {
      setResult(await job(setBusy))
    } catch (e) {
      console.error(e)
      setError('Gagal diproses. Kalau filenya besar, tutup aplikasi lain atau pisah dulu PDF-nya, lalu coba lagi.')
    } finally {
      setBusy(undefined)
    }
  }
  return { run, busy, error, result, clear: () => setResult(undefined), show: setResult }
}

export const unlockedNote = 'File asli memakai password, hasil ini tidak. Pasang lagi lewat menu Password kalau perlu.'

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

interface SwitchProps {
  on: boolean
  onChange: (on: boolean) => void
  children: ReactNode
}

export const SafeSwitch = (props: SwitchProps) => <Switch title="Mode Aman" {...props} />

export function Switch({ title, on, onChange, children }: SwitchProps & { title: string }) {
  return (
    <label className="switch">
      <span>
        <strong>{title}</strong>
        <small>{children}</small>
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

export const today = () =>
  new Intl.DateTimeFormat('id', { day: 'numeric', month: 'short', year: 'numeric' }).format(Date.now())
