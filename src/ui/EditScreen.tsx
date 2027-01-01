import { ArrowLeft, Check, Crop, Maximize, RotateCw, ScanLine, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Cancelled, cancelEnhance, downloadSize, isDownloaded, release } from '../enhance'
import { detectPhoto, render } from '../imaging/client'
import { FULL_QUAD, type Rotation } from '../imaging/types'
import { enhancePage, rememberEnhanced, renderPage, type Edit } from '../lib/pages'
import { back, go } from '../lib/router'
import { getPage, updatePage, type Look, type Page } from '../lib/store'
import { BlobImage, Busy, Sheet, useBlobUrl } from './common'
import { CropStage } from './CropStage'

const LOOKS: Look[] = ['auto', 'ai', 'gray', 'bw', 'original']
const LOOK_NAMES: Record<Look, string> = {
  auto: 'Bersih',
  ai: 'AI',
  gray: 'Abu-abu',
  bw: 'Hitam putih',
  original: 'Asli',
}
const PREVIEW_SIDE = 1400

export function EditScreen({ pageId, step }: { pageId: string; step: 'crop' | 'filter' }) {
  const [page, setPage] = useState<Page | null>()
  const [edit, setEdit] = useState<Edit>()

  useEffect(() => {
    getPage(pageId).then(
      (p) => {
        setPage(p ?? null)
        if (!p) return
        rememberEnhanced(p)
        setEdit({ corners: p.corners, rotation: p.rotation, filter: p.filter })
      },
      (e) => {
        console.error(e)
        setPage(null)
      },
    )
  }, [pageId])

  if (page === null) {
    return (
      <div className="screen dark">
        <div className="empty">
          <h2>Halaman ini nggak ada</h2>
          <button className="button primary" onClick={() => go({ screen: 'home' }, { replace: true })}>
            Ke daftar dokumen
          </button>
        </div>
      </div>
    )
  }
  if (!page || !edit) return <div className="screen dark" />
  return step === 'crop' ? (
    <CropStep page={page} edit={edit} setEdit={setEdit} />
  ) : (
    <FilterStep page={page} edit={edit} setEdit={setEdit} />
  )
}

interface StepProps {
  page: Page
  edit: Edit
  setEdit: (edit: Edit) => void
}

function CropStep({ page, edit, setEdit }: StepProps) {
  const src = useBlobUrl(page.photo)
  const [message, setMessage] = useState(
    page.corners.every((p, i) => p.x === FULL_QUAD[i].x && p.y === FULL_QUAD[i].y)
      ? 'Tepi kertas nggak ketemu. Geser sudutnya sendiri ya.'
      : 'Geser titiknya kalau belum pas.',
  )

  async function detect() {
    const corners = await detectPhoto(page.id, page.photo).catch(() => null)
    if (corners) setEdit({ ...edit, corners })
    setMessage(corners ? 'Tepi kertas ketemu.' : 'Tepi kertas nggak ketemu. Geser sudutnya sendiri ya.')
  }

  return (
    <div className="screen dark">
      <header className="top">
        <button className="icon-button" aria-label="Kembali" onClick={() => back({ screen: 'doc', docId: page.docId })}>
          <ArrowLeft />
        </button>
        <p role="status">{message}</p>
      </header>
      {src ? (
        <CropStage src={src} corners={edit.corners} onChange={(corners) => setEdit({ ...edit, corners })} />
      ) : (
        <div className="crop-area" />
      )}
      <footer className="bar">
        <button className="tool" onClick={() => void detect()}>
          <ScanLine aria-hidden /> Otomatis
        </button>
        <button className="tool" onClick={() => setEdit({ ...edit, corners: FULL_QUAD })}>
          <Maximize aria-hidden /> Semua
        </button>
        <button
          className="button primary grow"
          onClick={() => go({ screen: 'edit', pageId: page.id, step: 'filter' }, { replace: true })}
        >
          Lanjut
        </button>
      </footer>
    </div>
  )
}

function FilterStep({ page, edit, setEdit }: StepProps) {
  const [previews, setPreviews] = useState<Partial<Record<Look, Blob>>>({})
  const [shown, setShown] = useState<Blob>()
  const [original, setOriginal] = useState<Blob>()
  const [comparing, setComparing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const [askDownload, setAskDownload] = useState(false)
  /** Set while the AI model works. `download` is the progress of fetching it, 0..1. */
  const [thinking, setThinking] = useState<{ download?: number }>()
  const latest = useRef(0)
  const { corners, rotation, filter } = edit

  useEffect(() => {
    const run = ++latest.current
    const show = (id: Exclude<Look, 'ai'>) =>
      render({ key: page.id, photo: page.photo, corners, rotation, filter: id, maxSide: PREVIEW_SIDE })
    const isLatest = () => run === latest.current
    const load = async () => {
      setError(undefined)
      if (filter === 'ai') {
        const plain = await show('original')
        if (!isLatest()) return
        setOriginal(plain.blob)
        setShown(plain.blob)
        setThinking({})
        const result = await enhancePage(page.id, page.photo, { corners, rotation }, (download) => {
          if (isLatest()) setThinking(download < 1 ? { download } : {})
        })
        if (!isLatest()) return
        setThinking(undefined)
        setShown(result)
        setPreviews((p) => ({ ...p, ai: result }))
        return
      }
      const result = await show(filter)
      if (!isLatest()) return
      setShown(result.blob)
      const plain = filter === 'original' ? result : await show('original')
      if (isLatest()) setOriginal(plain.blob)
    }
    load().catch((e) => {
      if (e instanceof Cancelled || !isLatest()) return
      console.error(e)
      setThinking(undefined)
      if (filter !== 'ai') return setError('Pratinjau gagal dibuat. Coba lagi.')
      setError('AI gagal jalan di perangkat ini. Balik ke filter Bersih.')
      setFilter('auto')
    })
    return () => {
      latest.current++
      cancelEnhance()
      setThinking(undefined)
    }
  }, [page, corners, rotation, filter])

  // The model takes a lot of memory, so let go of it when leaving the editor.
  useEffect(() => release, [])

  useEffect(() => {
    let stopped = false
    const load = async () => {
      setPreviews({})
      for (const id of LOOKS) {
        if (id === 'ai') continue
        const r = await render({ key: page.id, photo: page.photo, corners, rotation, filter: id, maxSide: 360 })
        if (stopped) return
        setPreviews((p) => ({ ...p, [id]: r.blob }))
      }
    }
    load().catch(console.error)
    return () => {
      stopped = true
    }
  }, [page, corners, rotation])

  const setFilter = (next: Look) => setEdit({ ...edit, filter: next })

  async function choose(next: Look) {
    if (next === 'ai' && !(await isDownloaded())) setAskDownload(true)
    else setFilter(next)
  }

  async function save() {
    setSaving(true)
    setError(undefined)
    try {
      await updatePage({ ...page, ...(await renderPage(page.id, page.photo, edit)) })
      go({ screen: 'doc', docId: page.docId }, { replace: true })
    } catch (e) {
      console.error(e)
      setSaving(false)
      setError('Halaman gagal disimpan. Cek sisa penyimpanan, lalu coba lagi.')
    }
  }

  return (
    <div className="screen dark">
      <header className="top">
        <button className="icon-button" aria-label="Kembali" onClick={() => back({ screen: 'doc', docId: page.docId })}>
          <ArrowLeft />
        </button>
        <p role="status">{error}</p>
        {filter !== 'original' && (
          <button
            className="pill"
            aria-pressed={comparing}
            onPointerDown={() => setComparing(true)}
            onPointerUp={() => setComparing(false)}
            onPointerLeave={() => setComparing(false)}
            onPointerCancel={() => setComparing(false)}
            onKeyDown={(e) => e.key === ' ' && setComparing(true)}
            onKeyUp={() => setComparing(false)}
            onContextMenu={(e) => e.preventDefault()}
          >
            Tahan: lihat asli
          </button>
        )}
      </header>
      <main className="preview">
        <BlobImage blob={comparing && original ? original : shown} alt={comparing ? 'Hasil tanpa filter' : 'Hasil scan'} />
        {thinking && (
          <div className="thinking" role="status">
            {thinking.download === undefined ? (
              'AI lagi bersihin halaman'
            ) : (
              <>
                Download model AI {Math.round(thinking.download * 100)}%
                <progress value={thinking.download} aria-label="Download model AI" />
              </>
            )}
            <button className="pill" onClick={() => setFilter('auto')}>
              Batal
            </button>
          </div>
        )}
      </main>
      <div className="filters" role="radiogroup" aria-label="Filter">
        {LOOKS.map((id) => (
          <button
            key={id}
            role="radio"
            aria-checked={filter === id}
            className="filter"
            onClick={() => void choose(id)}
          >
            <span className="filter-thumb">
              {id === 'ai' && !previews.ai ? <Sparkles aria-hidden /> : <BlobImage blob={previews[id]} alt="" />}
            </span>
            {LOOK_NAMES[id]}
          </button>
        ))}
      </div>
      <footer className="bar">
        <button
          className="tool"
          onClick={() => go({ screen: 'edit', pageId: page.id, step: 'crop' }, { replace: true })}
        >
          <Crop aria-hidden /> Crop
        </button>
        <button
          className="tool"
          onClick={() => setEdit({ ...edit, rotation: ((rotation + 90) % 360) as Rotation })}
        >
          <RotateCw aria-hidden /> Putar
        </button>
        <button className="button primary grow" disabled={saving || thinking !== undefined} onClick={() => void save()}>
          <Check aria-hidden /> Simpan
        </button>
      </footer>
      {askDownload && (
        <Sheet title="Download model AI?" onClose={() => setAskDownload(false)}>
          <p>
            Ukurannya {Math.round(downloadSize / 1_000_000)} MB dan cukup sekali. Habis itu AI-nya jalan di perangkat
            ini, tanpa internet.
          </p>
          <p className="quiet">
            Cocok buat foto yang banyak bayangan atau pantulan. Warna dan garis tipis bisa sedikit berubah, jadi
            bandingin dulu sama aslinya.
          </p>
          <div className="sheet-actions">
            <form method="dialog">
              <button className="button">Nanti aja</button>
            </form>
            <button
              className="button primary"
              onClick={() => {
                setAskDownload(false)
                setFilter('ai')
              }}
            >
              Download
            </button>
          </div>
        </Sheet>
      )}
      {saving && <Busy>Menyimpan halaman</Busy>}
    </div>
  )
}
