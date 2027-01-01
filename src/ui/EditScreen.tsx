import { ArrowLeft, Check, Crop, Maximize, RotateCw, ScanLine } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { detectPhoto, render } from '../imaging/client'
import { FILTER_IDS, type FilterId } from '../imaging/enhance'
import { FULL_QUAD, type Rotation } from '../imaging/types'
import { renderPage, type Edit } from '../lib/pages'
import { back, go } from '../lib/router'
import { getPage, updatePage, type Page } from '../lib/store'
import { BlobImage, Busy, useBlobUrl } from './common'
import { CropStage } from './CropStage'

const FILTER_NAMES: Record<FilterId, string> = {
  auto: 'Bersih',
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
        if (p) setEdit({ corners: p.corners, rotation: p.rotation, filter: p.filter })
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
  const [previews, setPreviews] = useState<Partial<Record<FilterId, Blob>>>({})
  const [shown, setShown] = useState<Blob>()
  const [original, setOriginal] = useState<Blob>()
  const [comparing, setComparing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const latest = useRef(0)
  const { corners, rotation, filter } = edit

  useEffect(() => {
    const run = ++latest.current
    const show = (id: FilterId) =>
      render({ key: page.id, photo: page.photo, corners, rotation, filter: id, maxSide: PREVIEW_SIDE })
    const load = async () => {
      const result = await show(filter)
      if (run !== latest.current) return
      setShown(result.blob)
      const plain = filter === 'original' ? result : await show('original')
      if (run === latest.current) setOriginal(plain.blob)
    }
    load().catch((e) => {
      console.error(e)
      if (run === latest.current) setError('Pratinjau gagal dibuat. Coba lagi.')
    })
    return () => {
      latest.current++
    }
  }, [page, corners, rotation, filter])

  useEffect(() => {
    let stopped = false
    const load = async () => {
      for (const id of FILTER_IDS) {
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
      </main>
      <div className="filters" role="radiogroup" aria-label="Filter">
        {FILTER_IDS.map((id) => (
          <button
            key={id}
            role="radio"
            aria-checked={filter === id}
            className="filter"
            onClick={() => setEdit({ ...edit, filter: id })}
          >
            <span className="filter-thumb">
              <BlobImage blob={previews[id]} alt="" />
            </span>
            {FILTER_NAMES[id]}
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
        <button className="button primary grow" disabled={saving} onClick={() => void save()}>
          <Check aria-hidden /> Simpan
        </button>
      </footer>
      {saving && <Busy>Menyimpan halaman</Busy>}
    </div>
  )
}
