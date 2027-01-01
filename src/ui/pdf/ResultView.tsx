import { ArrowLeft, ChevronRight, LoaderCircle, Wrench } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { fileName } from '../../lib/pdf'
import { leaveLayers, useLayer } from '../../lib/router'
import { closePdf, openPdf, type OpenPdf } from '../../pdf/open'
import { Drawer } from '../Drawer'
import { FileActions } from '../FileActions'
import { handOver } from './carry'
import { PageViewer } from './PageViewer'
import { fileSize, type Part, type Result } from './parts'

/** What a tool made, to look at first. Saving is in a card at the bottom that grows when asked. */
export function ResultView({
  result,
  edit,
  onClose,
}: {
  result: Result
  /** Label of a button that goes back to the tool to change something. */
  edit?: string
  onClose: () => void
}) {
  const [part, setPart] = useState<Part>()
  const { parts } = result
  return (
    <Layer level={1} title={parts ? `${parts.length} file` : 'Hasil'} edit={edit} result={result} onClose={onClose}>
      {parts ? (
        <main className="content">
          <p className="quiet parts-note">Tap file buat lihat isinya atau simpan satu saja.</p>
          <ul className="file-list">
            {parts.map((p) => (
              <li key={p.name}>
                <button className="file-row" onClick={() => setPart(p)}>
                  <span className="doc-cover">{p.cover}</span>
                  <span className="doc-info">
                    <strong>{p.name}</strong>
                    <span>
                      {p.pages} halaman, {fileSize(p.file.size)}
                    </span>
                  </span>
                  <ChevronRight aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </main>
      ) : (
        <Preview result={result} />
      )}
      {part && (
        <Layer level={2} title={part.name} result={{ ...part, note: result.note }} onClose={() => setPart(undefined)}>
          <Preview result={part} />
        </Layer>
      )}
    </Layer>
  )
}

function Layer(props: {
  level: number
  title: string
  edit?: string
  result: Result
  onClose: () => void
  children: ReactNode
}) {
  const { level, title, edit, result, onClose, children } = props
  const ref = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const close = useLayer(level, onClose)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog
      ref={ref}
      className="result-view"
      aria-label={title}
      onCancel={(e) => {
        // Escape, and the back button on Android.
        if (e.target !== ref.current || !saving) return
        e.preventDefault()
        setSaving(false)
      }}
      onClose={close}
    >
      <div className="screen">
        <header className="top">
          <button className="icon-button" aria-label="Kembali" onClick={close}>
            <ArrowLeft />
          </button>
          <h2 className="tool-title">{title}</h2>
          {edit && (
            <button className="pill" onClick={close}>
              {edit}
            </button>
          )}
        </header>
        <div className="result-main">{children}</div>
        {saving && <div className="result-shade" onClick={() => setSaving(false)} />}
        <SaveCard result={result} open={saving} onOpen={setSaving} />
      </div>
    </dialog>
  )
}

function SaveCard({ result, open, onOpen }: { result: Result; open: boolean; onOpen: (open: boolean) => void }) {
  const [name, setName] = useState(result.name)
  const zip = Boolean(result.parts)
  const file = new File([result.file], fileName(name, zip ? 'zip' : undefined), {
    type: zip ? 'application/zip' : 'application/pdf',
  })
  return (
    <Drawer
      what="pilihan simpan"
      fit
      open={open}
      onOpen={onOpen}
      header={
        <p className="save-head">
          <strong>{file.name}</strong>
          <span>{result.summary ?? fileSize(file.size)}</span>
        </p>
      }
      actions={
        open ? (
          <div className="grow">
            <FileActions file={file} label="Download" />
          </div>
        ) : (
          <button className="button primary grow" onClick={() => onOpen(true)}>
            {zip ? 'Simpan semua' : 'Simpan'}
          </button>
        )
      }
    >
      <label className="field">
        Nama file
        <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} enterKeyHint="done" />
      </label>
      {zip && <p className="quiet">Semua PDF-nya digabung dalam satu file ZIP.</p>}
      {result.note && <p className="quiet">{result.note}</p>}
      {!zip && !result.password && (
        <button
          className="button"
          onClick={() => {
            handOver.give({ name: file.name.replace(/\.pdf$/, ''), file: result.file })
            leaveLayers({ screen: 'pdf' })
          }}
        >
          <Wrench aria-hidden /> Lanjut ke tool lain
        </button>
      )}
    </Drawer>
  )
}

/** Opens the finished file itself, so what is shown is what gets saved. */
function Preview({ result: { file, name, password } }: { result: Pick<Result, 'file' | 'name' | 'password'> }) {
  const [pdf, setPdf] = useState<OpenPdf>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let stopped = false
    let opened: OpenPdf | undefined
    openPdf(file, name, password).then(
      (made) => {
        if (stopped) return closePdf(made)
        opened = made
        setPdf(made)
      },
      (e) => {
        console.error(e)
        if (!stopped) setFailed(true)
      },
    )
    return () => {
      stopped = true
      if (opened) closePdf(opened)
    }
  }, [file, name, password])

  if (pdf) return <PageViewer pdf={pdf} />
  return (
    <div className="empty result-wait" role={failed ? 'alert' : 'status'}>
      {failed ? (
        <p>Preview-nya nggak bisa ditampilin. Filenya tetap bisa disimpan, tapi cek dulu isinya sebelum dikirim.</p>
      ) : (
        <>
          <LoaderCircle className="spin" aria-hidden />
          <p>Menyiapkan preview</p>
        </>
      )}
    </div>
  )
}
