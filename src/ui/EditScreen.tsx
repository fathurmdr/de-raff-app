import { ArrowLeft, Check, ChevronLeft, ChevronRight, Crop, ImageDown, Maximize, RotateCw, ScanLine, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Cancelled, cancelEnhance, downloadSize, isDownloaded, release, type Progress } from '../enhance'
import { NO_ADJUST, type Adjust } from '../imaging/adjust'
import { detectPhoto, render } from '../imaging/client'
import type { Look } from '../imaging/enhance'
import { FULL_QUAD, type Rotation } from '../imaging/types'
import type { RenderOptions } from '../imaging/worker'
import { enhancePage, rememberEnhanced, renderPage, type Edit } from '../lib/pages'
import { back, go } from '../lib/router'
import { getDoc, getPage, updatePage, type Page } from '../lib/store'
import { AdjustPanel } from './AdjustPanel'
import { AiProgress, rememberTime } from './AiProgress'
import { BlobImage, Busy, Sheet, useBlobUrl } from './common'
import { CropStage } from './CropStage'
import { ImageSheet, imageName } from './ImageSheet'
import { useSwipe } from './useSwipe'

const LOOKS: Look[] = ['auto', 'color', 'ai', 'gray', 'bw', 'original']
const LOOK_NAMES: Record<Look, string> = {
  auto: 'Bersih',
  color: 'Kartu & foto',
  ai: 'AI',
  gray: 'Abu-abu',
  bw: 'Hitam putih',
  original: 'Asli',
}
const PREVIEW_SIDE = 1400

/** Which side the next page slides in from, after a swipe. */
let arriving: 'next' | 'previous' | undefined

export function EditScreen({ pageId, step }: { pageId: string; step: 'crop' | 'filter' }) {
  const [page, setPage] = useState<Page | null>()
  const [edit, setEdit] = useState<Edit>()

  useEffect(() => {
    getPage(pageId).then(
      (p) => {
        setPage(p ?? null)
        if (!p) return
        rememberEnhanced(p)
        setEdit({ corners: p.corners, rotation: p.rotation, filter: p.filter, adjust: p.adjust ?? NO_ADJUST })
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
  const [shown, setShown] = useState<Blob>(page.result)
  const [original, setOriginal] = useState<Blob>()
  const [comparing, setComparing] = useState(false)
  const [saving, setSaving] = useState<'page' | 'image'>()
  const [image, setImage] = useState<{ name: string } & Pick<Page, 'result' | 'width' | 'height'>>()
  const [error, setError] = useState<string>()
  const [askDownload, setAskDownload] = useState(false)
  const [adjusting, setAdjusting] = useState(false)
  /** Set while the AI model works. */
  const [progress, setProgress] = useState<Progress>()
  /** The AI result for the current crop and rotation. */
  const [enhanced, setEnhanced] = useState<Blob>()
  const { corners, rotation, filter, adjust } = edit
  const waitingForAi = filter === 'ai' && !enhanced

  useEffect(() => {
    let stopped = false
    render({ key: page.id, photo: page.photo, corners, rotation, filter: 'original', maxSide: PREVIEW_SIDE }).then(
      (r) => !stopped && setOriginal(r.blob),
      console.error,
    )
    return () => {
      stopped = true
    }
  }, [page, corners, rotation])

  useEffect(() => {
    if (filter !== 'ai') return
    let stopped = false
    let cleaningSince = 0
    setError(undefined)
    enhancePage(page.id, page.photo, { corners, rotation }, (p) => {
      if (stopped) return
      if (p.stage === 'clean' && p.fraction === 0) cleaningSince = performance.now()
      setProgress(p)
    }).then(
      (blob) => {
        if (stopped) return
        if (cleaningSince) rememberTime(performance.now() - cleaningSince)
        setProgress(undefined)
        setEnhanced(blob)
        setPreviews((p) => ({ ...p, ai: blob }))
      },
      (e) => {
        if (stopped || e instanceof Cancelled) return
        console.error(e)
        setError('AI gagal jalan di perangkat ini. Balik ke filter Bersih.')
        setLook('auto')
      },
    )
    return () => {
      stopped = true
      cancelEnhance()
      setProgress(undefined)
      setEnhanced(undefined)
    }
  }, [page, corners, rotation, filter])

  // While a slider moves, only the newest position is drawn. Older ones are skipped.
  const wanted = useRef<RenderOptions>(undefined)
  const drawing = useRef(false)
  useEffect(() => {
    const base = { key: page.id, photo: page.photo, corners, rotation, maxSide: PREVIEW_SIDE }
    wanted.current = waitingForAi
      ? { ...base, filter: 'original' }
      : { ...base, filter, adjust, enhanced }
    if (drawing.current) return
    drawing.current = true
    const draw = async () => {
      try {
        while (wanted.current) {
          const next = wanted.current
          wanted.current = undefined
          setShown((await render(next)).blob)
        }
      } catch (e) {
        console.error(e)
        setError('Pratinjau gagal dibuat. Coba lagi.')
      } finally {
        drawing.current = false
      }
    }
    void draw()
  }, [page, corners, rotation, filter, adjust, enhanced, waitingForAi])

  // The model takes a lot of memory, so let go of it when leaving the editor.
  useEffect(() => release, [])

  useEffect(() => {
    let stopped = false
    const load = async () => {
      setPreviews((p) => ({ ai: p.ai }))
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

  // Every filter keeps its own adjustments while switching back and forth.
  const adjusts = useRef<Partial<Record<Look, Adjust>>>({})
  function setLook(next: Look) {
    adjusts.current[filter] = adjust
    setEdit({ ...edit, filter: next, adjust: adjusts.current[next] ?? NO_ADJUST })
  }

  async function choose(next: Look) {
    setError(undefined)
    if (next === 'ai' && !(await isDownloaded())) setAskDownload(true)
    else if (next !== filter) setLook(next)
  }

  /** The page as it looks right now, in full size, also when it is not saved yet. */
  async function saveImage() {
    setSaving('image')
    setError(undefined)
    try {
      const rendered = await renderPage(page.id, page.photo, edit)
      const doc = (await getDoc(page.docId))?.doc
      const index = doc?.pageIds.indexOf(page.id) ?? 0
      setImage({ ...rendered, name: imageName(doc?.name ?? 'Scan', index, doc?.pageIds.length ?? 1) })
    } catch (e) {
      console.error(e)
      setError('Gambar gagal dibuat. Coba lagi.')
    } finally {
      setSaving(undefined)
    }
  }

  const [pageIds, setPageIds] = useState<string[]>([])
  useEffect(() => {
    getDoc(page.docId).then((d) => setPageIds(d?.doc.pageIds ?? []), console.error)
  }, [page.docId])
  const index = pageIds.indexOf(page.id)

  const [slide] = useState(arriving)
  useEffect(() => {
    arriving = undefined
  }, [])

  /** Moves to the page before or after this one. Changes are saved first. */
  async function turn(by: 1 | -1) {
    const pageId = pageIds[index + by]
    if (!pageId || saving) return
    const changed =
      page.filter !== filter ||
      page.rotation !== rotation ||
      JSON.stringify([page.corners, page.adjust ?? NO_ADJUST]) !== JSON.stringify([corners, adjust])
    // An AI result that isn't there yet is left out, so turning the page never has to wait for it.
    if (changed && !waitingForAi) {
      setSaving('page')
      try {
        await updatePage({ ...page, ...(await renderPage(page.id, page.photo, edit)) })
      } catch (e) {
        console.error(e)
        setSaving(undefined)
        setError('Halaman gagal disimpan. Cek sisa penyimpanan, lalu coba lagi.')
        return
      }
    }
    arriving = by === 1 ? 'next' : 'previous'
    go({ screen: 'edit', pageId, step: 'filter' }, { replace: true })
  }
  const swipe = useSwipe({
    onNext: index >= 0 && index < pageIds.length - 1 ? () => void turn(1) : undefined,
    onPrevious: index > 0 ? () => void turn(-1) : undefined,
  })

  async function save() {
    setSaving('page')
    setError(undefined)
    try {
      await updatePage({ ...page, ...(await renderPage(page.id, page.photo, edit)) })
      go({ screen: 'doc', docId: page.docId }, { replace: true })
    } catch (e) {
      console.error(e)
      setSaving(undefined)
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
        <button
          className="icon-button"
          aria-label="Simpan atau bagikan gambar"
          disabled={saving !== undefined || waitingForAi}
          onClick={() => void saveImage()}
        >
          <ImageDown />
        </button>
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
      <main className="preview" {...swipe.handlers}>
        <div className={`preview-page ${slide ?? ''}`} style={swipe.style}>
          <BlobImage
            blob={comparing && original ? original : shown}
            alt={comparing ? 'Hasil tanpa filter' : 'Hasil scan'}
          />
        </div>
        {progress && <AiProgress progress={progress} onCancel={() => setLook('auto')} />}
      </main>
      {pageIds.length > 1 && index >= 0 && (
        <nav className="pager" aria-label="Halaman">
          <button
            className="icon-button"
            aria-label="Halaman sebelumnya"
            disabled={index === 0}
            onClick={() => void turn(-1)}
          >
            <ChevronLeft />
          </button>
          <span>
            {index + 1} dari {pageIds.length}
          </span>
          <button
            className="icon-button"
            aria-label="Halaman berikutnya"
            disabled={index === pageIds.length - 1}
            onClick={() => void turn(1)}
          >
            <ChevronRight />
          </button>
        </nav>
      )}
      {adjusting ? (
        <AdjustPanel
          look={filter}
          adjust={adjust}
          onChange={(next) => setEdit({ ...edit, adjust: next })}
          onClose={() => setAdjusting(false)}
        />
      ) : (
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
      )}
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
        <button className="tool" aria-pressed={adjusting} onClick={() => setAdjusting(!adjusting)}>
          <SlidersHorizontal aria-hidden /> Atur
        </button>
        <button className="button primary grow" disabled={saving !== undefined || waitingForAi} onClick={() => void save()}>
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
                setLook('ai')
              }}
            >
              Download
            </button>
          </div>
        </Sheet>
      )}
      {image && <ImageSheet name={image.name} page={image} onClose={() => setImage(undefined)} />}
      {saving && <Busy>{saving === 'page' ? 'Menyimpan halaman' : 'Nyiapin gambar'}</Busy>}
    </div>
  )
}
