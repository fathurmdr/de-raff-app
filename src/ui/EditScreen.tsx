import { ArrowLeft, Check, ChevronLeft, ChevronRight, Crop, ImageDown, Maximize, RotateCw, ScanLine, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Cancelled, cancelEnhance, downloadSize, isDownloaded, release, type Progress } from '../enhance'
import { fullAdjust, NO_ADJUST, type Adjust } from '../imaging/adjust'
import { detectPhoto, render } from '../imaging/client'
import type { Look } from '../imaging/enhance'
import { FULL_QUAD, type Rotation } from '../imaging/types'
import type { RenderOptions, Turned } from '../imaging/worker'
import { enhancePage, rememberEnhanced, renderPage, type Edit } from '../lib/pages'
import { back, go } from '../lib/router'
import { deleteDoc, getDoc, getPage, removePage, updatePage, type Page } from '../lib/store'
import { AdjustPanel } from './AdjustPanel'
import { AiProgress, rememberTime } from './AiProgress'
import { BlobImage, Busy, Sheet, useBlobUrl } from './common'
import { CropStage } from './CropStage'
import { ImageSheet, imageName } from './ImageSheet'
import { PageTrack, SLIDE_MS } from './PageTrack'
import { TurningImage, type Picture } from './TurningImage'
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

/** What was on screen when turning the page, so the next one shows at once instead of loading again. */
let turned: { page: Page; pages: Page[] } | undefined

const startEdit = (p: Page): Edit => ({
  corners: p.corners,
  rotation: p.rotation,
  filter: p.filter,
  adjust: fullAdjust(p.adjust),
})

export function EditScreen({ pageId, step }: { pageId: string; step: 'crop' | 'filter' }) {
  const [known] = useState(() => (turned?.page.id === pageId ? turned : undefined))
  const [page, setPage] = useState<Page | null | undefined>(known?.page)
  const [edit, setEdit] = useState<Edit | undefined>(known && startEdit(known.page))

  useEffect(() => {
    turned = undefined
    if (known) return
    getPage(pageId).then(
      (p) => {
        setPage(p ?? null)
        if (!p) return
        rememberEnhanced(p)
        setEdit(startEdit(p))
      },
      (e) => {
        console.error(e)
        setPage(null)
      },
    )
  }, [pageId, known])

  if (page === null) {
    return (
      <div className="screen dark">
        <div className="empty">
          <h2>Halaman tidak ditemukan</h2>
          <button className="button primary" onClick={() => go({ screen: 'home' }, { replace: true })}>
            Kembali ke beranda
          </button>
        </div>
      </div>
    )
  }
  if (!page || !edit) return <div className="screen dark" />
  return step === 'crop' ? (
    <CropStep page={page} edit={edit} setEdit={setEdit} />
  ) : (
    <FilterStep page={page} edit={edit} setEdit={setEdit} knownPages={known?.pages} />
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
      ? 'Tepi dokumen tidak terdeteksi. Sesuaikan sudutnya.'
      : 'Sesuaikan sudut dokumen',
  )

  // Decoding the photo takes a while on a phone. Done now, the new crop shows sooner.
  useEffect(() => {
    const { id: key, photo, corners } = page
    render({ key, photo, corners, rotation: 0, filter: 'original', maxSide: 360 }).catch(console.error)
  }, [page])

  async function detect() {
    const corners = await detectPhoto(page.id, page.photo).catch(() => null)
    if (corners) setEdit({ ...edit, corners })
    setMessage(corners ? 'Dokumen terdeteksi' : 'Tepi dokumen tidak terdeteksi. Sesuaikan sudutnya.')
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

function FilterStep({ page, edit, setEdit, knownPages }: StepProps & { knownPages?: Page[] }) {
  const [previews, setPreviews] = useState<Partial<Record<Look, Blob>>>({})
  /** Quarter turns since this screen opened. */
  const [turn, setTurn] = useState(0)
  const [shown, setShown] = useState<Picture>(() => ({
    blob: page.result,
    // Already turned, but not saved yet, when coming back from the crop screen.
    turn: -((edit.rotation - page.rotation + 360) % 360) / 90,
  }))
  const [original, setOriginal] = useState<Picture>()
  const [comparing, setComparing] = useState(false)
  const [saving, setSaving] = useState<'page' | 'image'>()
  const [image, setImage] = useState<{ name: string } & Pick<Page, 'result' | 'width' | 'height'>>()
  const [error, setError] = useState<string>()
  const [askDownload, setAskDownload] = useState(false)
  const [askDelete, setAskDelete] = useState(false)
  const [adjusting, setAdjusting] = useState(false)
  /** Set while the AI model works. */
  const [progress, setProgress] = useState<Progress>()
  /** The AI result for the current crop. */
  const [enhanced, setEnhanced] = useState<Turned>()
  const { corners, rotation, filter, adjust } = edit
  const waitingForAi = filter === 'ai' && !enhanced

  const turnedTo = useRef(rotation)
  turnedTo.current = rotation
  useEffect(() => {
    if (filter !== 'ai') return
    let stopped = false
    let cleaningSince = 0
    setError(undefined)
    // Turning the page does not run the model again, the result is turned instead.
    enhancePage(page.id, page.photo, { corners, rotation: turnedTo.current }, (p) => {
      if (stopped) return
      if (p.stage === 'clean' && p.fraction === 0) cleaningSince = performance.now()
      setProgress(p)
    }).then(
      (image) => {
        if (stopped) return
        if (cleaningSince) rememberTime(performance.now() - cleaningSince)
        setProgress(undefined)
        setEnhanced(image)
      },
      (e) => {
        if (stopped || e instanceof Cancelled) return
        console.error(e)
        setError('Filter AI tidak bisa dijalankan di perangkat ini. Filter diganti ke Bersih.')
        setLook('auto')
      },
    )
    return () => {
      stopped = true
      cancelEnhance()
      setProgress(undefined)
      setEnhanced(undefined)
    }
  }, [page, corners, filter])

  // While a slider moves, only the newest position is drawn. Older ones are skipped.
  const wanted = useRef<RenderOptions & { turn: number }>(undefined)
  const drawing = useRef(false)
  const drawn = useRef(false)
  useEffect(() => {
    const base = { key: page.id, photo: page.photo, corners, rotation, turn, maxSide: PREVIEW_SIDE }
    wanted.current = waitingForAi
      ? { ...base, filter: 'original' }
      : { ...base, filter, adjust, enhanced }
    if (drawing.current) return
    drawing.current = true
    const draw = async () => {
      try {
        while (wanted.current) {
          const { turn, ...next } = wanted.current
          wanted.current = undefined
          // Sharpening takes the longest. After a new crop, show the page before that is done.
          if (next.adjust?.sharpness && next.corners !== page.corners && !drawn.current) {
            setShown({ blob: (await render({ ...next, adjust: { ...next.adjust, sharpness: 0 } })).blob, turn })
            drawn.current = true
            if (wanted.current) continue
          }
          setShown({ blob: (await render(next)).blob, turn })
        }
      } catch (e) {
        console.error(e)
        setError('Pratinjau gagal dibuat. Coba lagi.')
      } finally {
        drawing.current = false
      }
    }
    void draw()
  }, [page, corners, rotation, turn, filter, adjust, enhanced, waitingForAi])

  // The model takes a lot of memory, so let go of it when leaving the editor.
  useEffect(() => release, [])

  // The button of the AI filter keeps its picture after switching to another filter.
  const cleaned = useRef<Turned>(undefined)
  useEffect(() => {
    if (!enhanced) return
    cleaned.current = enhanced
    let stopped = false
    render({ key: page.id, photo: page.photo, corners, rotation: turnedTo.current, filter: 'ai', enhanced, maxSide: 360 }).then(
      (r) => !stopped && setPreviews((p) => ({ ...p, ai: r.blob })),
      console.error,
    )
    return () => {
      stopped = true
    }
  }, [page, corners, enhanced])

  useEffect(() => {
    let stopped = false
    // One at a time and after the page itself, so that never has to wait for more than one of these.
    const load = async () => {
      const base = { key: page.id, photo: page.photo, corners, rotation }
      const plain = await render({ ...base, filter: 'original', maxSide: PREVIEW_SIDE })
      if (stopped) return
      setOriginal({ blob: plain.blob, turn })
      for (const id of LOOKS) {
        if (id === 'ai' && !cleaned.current) continue
        const r = await render({ ...base, filter: id, enhanced: id === 'ai' ? cleaned.current : undefined, maxSide: 360 })
        if (stopped) return
        setPreviews((p) => ({ ...p, [id]: r.blob }))
      }
    }
    load().catch(console.error)
    return () => {
      stopped = true
    }
  }, [page, corners, rotation, turn])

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

  const [pages, setPages] = useState(knownPages ?? [])
  useEffect(() => {
    if (!knownPages) getDoc(page.docId).then((d) => setPages(d?.pages ?? []), console.error)
  }, [page.docId, knownPages])
  const index = pages.findIndex((p) => p.id === page.id)
  const before = index > 0 ? pages[index - 1] : undefined
  const after = index >= 0 ? pages[index + 1] : undefined

  /** The side the track is moving to while the page turns. */
  const [turning, setTurning] = useState<1 | -1>()
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])

  /** Moves to the page before or after this one. Changes are saved first. */
  async function turnPage(by: 1 | -1) {
    const target = by === 1 ? after : before
    if (!target || saving || turning) return
    setTurning(by)
    setError(undefined)
    const slid = new Promise((resolve) => setTimeout(resolve, SLIDE_MS))
    let current = page
    let settled = false
    const changed =
      page.filter !== filter ||
      page.rotation !== rotation ||
      JSON.stringify([page.corners, fullAdjust(page.adjust)]) !== JSON.stringify([corners, adjust])
    // An AI result that isn't there yet is left out, so turning the page never has to wait for it.
    if (changed && !waitingForAi) {
      // Saving starts right away. It only shows when it takes longer than the slide.
      void slid.then(() => !settled && open.current && setSaving('page'))
      try {
        current = { ...page, ...(await renderPage(page.id, page.photo, edit)) }
        await updatePage(current)
        settled = true
      } catch (e) {
        console.error(e)
        settled = true
        await slid
        setSaving(undefined)
        setTurning(undefined)
        setError('Halaman gagal disimpan. Periksa sisa penyimpanan, lalu coba lagi.')
        return
      }
    }
    await slid
    // The user may have gone back in the meantime.
    if (!open.current) return
    rememberEnhanced(target)
    turned = { page: target, pages: pages.map((p) => (p.id === page.id ? current : p)) }
    go({ screen: 'edit', pageId: target.id, step: 'filter' }, { replace: true })
  }
  const swipe = useSwipe({
    onNext: after ? () => void turnPage(1) : undefined,
    onPrevious: before ? () => void turnPage(-1) : undefined,
  })

  /** The document shows next, with a button to undo this. */
  async function remove() {
    // A document can't be empty, so then this is about the document.
    if (pages.length === 1) return setAskDelete(true)
    try {
      await removePage(page.docId, page.id)
      go({ screen: 'doc', docId: page.docId }, { replace: true })
    } catch (e) {
      console.error(e)
      setError('Halaman gagal dihapus. Coba lagi.')
    }
  }

  async function save() {
    setSaving('page')
    setError(undefined)
    try {
      await updatePage({ ...page, ...(await renderPage(page.id, page.photo, edit)) })
      go({ screen: 'doc', docId: page.docId }, { replace: true })
    } catch (e) {
      console.error(e)
      setSaving(undefined)
      setError('Halaman gagal disimpan. Periksa sisa penyimpanan, lalu coba lagi.')
    }
  }

  return (
    <div className="screen dark" inert={turning !== undefined && !saving}>
      <header className="top">
        <button className="icon-button" aria-label="Kembali" onClick={() => back({ screen: 'doc', docId: page.docId })}>
          <ArrowLeft />
        </button>
        <p role="status">{error}</p>
        <button
          className="icon-button"
          aria-label="Hapus halaman"
          disabled={saving !== undefined || pages.length === 0}
          onClick={() => void remove()}
        >
          <Trash2 />
        </button>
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
            className="icon-button hold"
            aria-label="Tahan untuk melihat foto asli"
            title="Tahan untuk melihat foto asli"
            aria-pressed={comparing}
            disabled={!original}
            onPointerDown={() => setComparing(true)}
            onPointerUp={() => setComparing(false)}
            onPointerLeave={() => setComparing(false)}
            onPointerCancel={() => setComparing(false)}
            onKeyDown={(e) => e.key === ' ' && setComparing(true)}
            onKeyUp={() => setComparing(false)}
            onContextMenu={(e) => e.preventDefault()}
          >
            <CompareIcon />
          </button>
        )}
      </header>
      <main className="preview" {...swipe.handlers}>
        <PageTrack before={before?.result} after={after?.result} offset={swipe.offset} turning={turning}>
          {/* Both stay loaded, so comparing switches without a blank moment in between. */}
          <div className="layer" hidden={comparing}>
            <TurningImage picture={shown} turn={turn} alt="Hasil scan" />
          </div>
          <div className="layer" hidden={!comparing}>
            <TurningImage picture={original} turn={turn} alt="Hasil tanpa filter" />
          </div>
        </PageTrack>
        {comparing && <span className="badge">Asli</span>}
        {progress && !turning && <AiProgress progress={progress} onCancel={() => setLook('auto')} />}
      </main>
      {pages.length > 1 && index >= 0 && (
        <nav className="pager" aria-label="Halaman">
          <button
            className="icon-button"
            aria-label="Halaman sebelumnya"
            disabled={!before}
            onClick={() => void turnPage(-1)}
          >
            <ChevronLeft />
          </button>
          <span>
            {index + 1} dari {pages.length}
          </span>
          <button
            className="icon-button"
            aria-label="Halaman berikutnya"
            disabled={!after}
            onClick={() => void turnPage(1)}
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
          onClick={() => {
            setTurn(turn + 1)
            setEdit({ ...edit, rotation: ((rotation + 90) % 360) as Rotation })
          }}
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
      {askDelete && (
        <Sheet title="Hapus dokumen ini?" onClose={() => setAskDelete(false)}>
          <p>Dokumen ini hanya punya satu halaman. Halaman dan foto aslinya akan dihapus dari perangkat ini.</p>
          <div className="sheet-actions">
            <form method="dialog">
              <button className="button">Batal</button>
            </form>
            <button
              className="button danger"
              onClick={() => void deleteDoc(page.docId).then(() => go({ screen: 'home' }, { replace: true }))}
            >
              Hapus dokumen
            </button>
          </div>
        </Sheet>
      )}
      {askDownload && (
        <Sheet title="Unduh model AI?" onClose={() => setAskDownload(false)}>
          <p>
            Ukurannya {Math.round(downloadSize / 1_000_000)} MB dan cukup diunduh sekali. Setelah itu bisa dipakai tanpa
            internet.
          </p>
          <p className="quiet">
            Cocok untuk foto dengan banyak bayangan atau pantulan. Warna dan garis tipis bisa sedikit berubah, jadi
            bandingkan dengan aslinya.
          </p>
          <div className="sheet-actions">
            <form method="dialog">
              <button className="button">Nanti</button>
            </form>
            <button
              className="button primary"
              onClick={() => {
                setAskDownload(false)
                setLook('ai')
              }}
            >
              Unduh
            </button>
          </div>
        </Sheet>
      )}
      {image && <ImageSheet name={image.name} page={image} onClose={() => setImage(undefined)} />}
      {saving && <Busy>{saving === 'page' ? 'Menyimpan halaman' : 'Menyiapkan gambar'}</Busy>}
    </div>
  )
}

/** A picture split in two, with one half filled: before and after. */
function CompareIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4z" fill="currentColor" />
      <path d="M12 2v20" />
    </svg>
  )
}
