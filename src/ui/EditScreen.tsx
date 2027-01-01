import { ArrowLeft, Check, ChevronLeft, ChevronRight, Crop, Droplet, ImageDown, Maximize, RotateCw, ScanLine, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Cancelled, cancelEnhance, checkModel, release, type Job, type Progress } from '../enhance'
import { NO_ADJUST, type Adjust } from '../imaging/adjust'
import { detectPhoto, render } from '../imaging/client'
import type { Look } from '../imaging/enhance'
import { FULL_QUAD, type Quad, type Rotation } from '../imaging/types'
import type { RenderOptions } from '../imaging/worker'
import { enhancePage, knownSmooth, rememberModels, renderPage, smoothPage, type Edit } from '../lib/pages'
import { back, go } from '../lib/router'
import { getDoc, getPage, updatePage, type Page } from '../lib/store'
import { AdjustPanel } from './AdjustPanel'
import { AiProgress, rememberTime } from './AiProgress'
import { BlobImage, Busy, Sheet, useBlobUrl } from './common'
import { CropStage } from './CropStage'
import { ImageSheet, imageName } from './ImageSheet'
import { PageTrack, SLIDE_MS } from './PageTrack'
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
  adjust: p.adjust ?? NO_ADJUST,
  smooth: p.smoothed !== undefined,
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
        rememberModels(p)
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
      ? 'Tepi kertas nggak ketemu. Geser sudutnya sendiri ya.'
      : 'Geser titiknya kalau belum pas.',
  )

  // A different crop needs the slow smoothing again, so that only happens when asked for.
  const recrop = (corners: Quad) => setEdit({ ...edit, corners, smooth: false })

  async function detect() {
    const corners = await detectPhoto(page.id, page.photo).catch(() => null)
    if (corners) recrop(corners)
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
        <CropStage src={src} corners={edit.corners} onChange={recrop} />
      ) : (
        <div className="crop-area" />
      )}
      <footer className="bar">
        <button className="tool" onClick={() => void detect()}>
          <ScanLine aria-hidden /> Otomatis
        </button>
        <button className="tool" onClick={() => recrop(FULL_QUAD)}>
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
  const [shown, setShown] = useState<Blob>(page.result)
  const [original, setOriginal] = useState<Blob>()
  const [comparing, setComparing] = useState(false)
  const [saving, setSaving] = useState<'page' | 'image'>()
  const [image, setImage] = useState<{ name: string } & Pick<Page, 'result' | 'width' | 'height'>>()
  const [error, setError] = useState<string>()
  const [ask, setAsk] = useState<{ job: Job } & Awaited<ReturnType<typeof checkModel>>>()
  const [adjusting, setAdjusting] = useState(false)
  /** Set while a model works. */
  const [progress, setProgress] = useState<{ job: Job } & Progress>()
  /** The AI result for the current crop and rotation. */
  const [enhanced, setEnhanced] = useState<Blob>()
  const { corners, rotation, filter, adjust, smooth } = edit
  /** The page without grain, for the current crop. */
  const [smoothed, setSmoothed] = useState(() => (smooth ? knownSmooth(page.id, corners) : undefined))
  const waitingForSmooth = smooth && !smoothed
  const waitingForAi = filter === 'ai' && !enhanced
  const waiting = waitingForSmooth || waitingForAi
  /** For work that ends long after it started. */
  const latest = useRef(edit)
  latest.current = edit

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
    if (!smooth) return
    let stopped = false
    setError(undefined)
    const watch = watchProgress('smooth', (p) => !stopped && setProgress(p))
    const letSleep = keepAwake()
    smoothPage(page.id, page.photo, corners, watch.report)
      .then(
        (blob) => {
          if (stopped) return
          watch.finish()
          setSmoothed(blob)
        },
        (e) => {
          if (stopped || e instanceof Cancelled) return
          console.error(e)
          setProgress(undefined)
          setError('Penghalus gagal jalan di perangkat ini.')
          setEdit({ ...latest.current, smooth: false })
        },
      )
      .finally(letSleep)
    return () => {
      stopped = true
      cancelEnhance()
      letSleep()
      setProgress(undefined)
      setSmoothed(undefined)
    }
  }, [page, corners, smooth, setEdit])

  useEffect(() => {
    if (filter !== 'ai' || waitingForSmooth) return
    let stopped = false
    setError(undefined)
    const watch = watchProgress('ai', (p) => !stopped && setProgress(p))
    enhancePage(page.id, page.photo, { corners, rotation, smooth }, watch.report).then(
      (blob) => {
        if (stopped) return
        watch.finish()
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
  }, [page, corners, rotation, filter, smooth, waitingForSmooth])

  // While a slider moves, only the newest position is drawn. Older ones are skipped.
  const wanted = useRef<RenderOptions>(undefined)
  const drawing = useRef(false)
  useEffect(() => {
    const base = { key: page.id, photo: page.photo, corners, rotation, smoothed, maxSide: PREVIEW_SIDE }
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
  }, [page, corners, rotation, filter, adjust, smoothed, enhanced, waitingForAi])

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
    const model = next === 'ai' && (await checkModel('ai'))
    if (model && !model.downloaded) setAsk({ job: 'ai', ...model })
    else if (next !== filter) setLook(next)
  }

  async function toggleSmooth() {
    setError(undefined)
    if (smooth || knownSmooth(page.id, corners)) setEdit({ ...edit, smooth: !smooth })
    else setAsk({ job: 'smooth', ...(await checkModel('smooth')) })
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
  async function turn(by: 1 | -1) {
    const target = by === 1 ? after : before
    if (!target || saving || turning) return
    setTurning(by)
    setError(undefined)
    const slid = new Promise((resolve) => setTimeout(resolve, SLIDE_MS))
    let current = page
    let settled = false
    // What isn't ready yet is left out, so turning the page never has to wait for a model.
    const ready = { ...edit, smooth: smooth && !waitingForSmooth }
    const changed =
      ready.smooth !== (page.smoothed !== undefined) ||
      page.filter !== filter ||
      page.rotation !== rotation ||
      JSON.stringify([page.corners, page.adjust ?? NO_ADJUST]) !== JSON.stringify([corners, adjust])
    if (changed && !waitingForAi) {
      // Saving starts right away. It only shows when it takes longer than the slide.
      void slid.then(() => !settled && open.current && setSaving('page'))
      try {
        current = { ...page, ...(await renderPage(page.id, page.photo, ready)) }
        await updatePage(current)
        settled = true
      } catch (e) {
        console.error(e)
        settled = true
        await slid
        setSaving(undefined)
        setTurning(undefined)
        setError('Halaman gagal disimpan. Cek sisa penyimpanan, lalu coba lagi.')
        return
      }
    }
    await slid
    // The user may have gone back in the meantime.
    if (!open.current) return
    rememberModels(target)
    turned = { page: target, pages: pages.map((p) => (p.id === page.id ? current : p)) }
    go({ screen: 'edit', pageId: target.id, step: 'filter' }, { replace: true })
  }
  const swipe = useSwipe({
    onNext: after ? () => void turn(1) : undefined,
    onPrevious: before ? () => void turn(-1) : undefined,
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
    <div className="screen dark" inert={turning !== undefined && !saving}>
      <header className="top">
        <button className="icon-button" aria-label="Kembali" onClick={() => back({ screen: 'doc', docId: page.docId })}>
          <ArrowLeft />
        </button>
        <p role="status">{error}</p>
        <button
          className="icon-button"
          aria-label="Simpan atau bagikan gambar"
          disabled={saving !== undefined || waiting}
          onClick={() => void saveImage()}
        >
          <ImageDown />
        </button>
        {filter !== 'original' && (
          <button
            className="icon-button hold"
            aria-label="Tahan buat lihat asli"
            title="Tahan buat lihat asli"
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
            <BlobImage blob={shown} alt="Hasil scan" />
          </div>
          <div className="layer" hidden={!comparing}>
            <BlobImage blob={original} alt="Hasil tanpa filter" />
          </div>
        </PageTrack>
        {comparing && <span className="badge">Asli</span>}
        {progress && !turning && (
          <AiProgress
            job={progress.job}
            progress={progress}
            onCancel={() => (progress.job === 'ai' ? setLook('auto') : setEdit({ ...edit, smooth: false }))}
          />
        )}
      </main>
      {pages.length > 1 && index >= 0 && (
        <nav className="pager" aria-label="Halaman">
          <button
            className="icon-button"
            aria-label="Halaman sebelumnya"
            disabled={!before}
            onClick={() => void turn(-1)}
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
        <button className="tool" aria-pressed={smooth} onClick={() => void toggleSmooth()}>
          <Droplet aria-hidden /> Haluskan
        </button>
        <button className="button primary grow" disabled={saving !== undefined || waiting} onClick={() => void save()}>
          <Check aria-hidden /> Simpan
        </button>
      </footer>
      {ask && (
        <Sheet
          title={ask.job === 'ai' ? 'Download model AI?' : 'Haluskan halaman ini?'}
          onClose={() => setAsk(undefined)}
        >
          {ask.job === 'smooth' && (
            <p>
              Bintik dan noise foto dihilangin, jadi hasilnya lebih halus.{' '}
              {ask.gpu
                ? 'Prosesnya bisa makan beberapa menit, tergantung HP-nya.'
                : 'Browser ini nggak bisa pakai GPU, jadi satu halaman bisa makan 5 menit atau lebih.'}{' '}
              Biarin app-nya kebuka sampai selesai.
            </p>
          )}
          {!ask.downloaded && (
            <p>
              Modelnya {Math.round(ask.bytes / 1_000_000)} MB dan cukup di-download sekali. Habis itu jalan di perangkat
              ini, tanpa internet.
            </p>
          )}
          <p className="quiet">
            {ask.job === 'ai'
              ? 'Cocok buat foto yang banyak bayangan atau pantulan. Warna dan garis tipis bisa sedikit berubah, jadi bandingin dulu sama aslinya.'
              : 'Garis yang tipis banget bisa ikut pudar, jadi bandingin dulu sama aslinya.'}
          </p>
          <div className="sheet-actions">
            <form method="dialog">
              <button className="button">Nanti aja</button>
            </form>
            <button
              className="button primary"
              onClick={() => {
                setAsk(undefined)
                if (ask.job === 'ai') setLook('ai')
                else setEdit({ ...edit, smooth: true })
              }}
            >
              {ask.job === 'ai' ? 'Download' : 'Haluskan'}
            </button>
          </div>
        </Sheet>
      )}
      {image && <ImageSheet name={image.name} page={image} onClose={() => setImage(undefined)} />}
      {saving && <Busy>{saving === 'page' ? 'Menyimpan halaman' : 'Nyiapin gambar'}</Busy>}
    </div>
  )
}

/** Passes progress on, and times the cleaning for the estimate of the next page. */
function watchProgress(job: Job, onProgress: (p: ({ job: Job } & Progress) | undefined) => void) {
  let since = 0
  return {
    report(p: Progress) {
      if (p.stage === 'clean' && p.fraction === 0) since = performance.now()
      onProgress({ job, ...p })
    },
    finish() {
      if (since) rememberTime(job, performance.now() - since)
      onProgress(undefined)
    },
  }
}

/** Keeps the screen on, because a phone that goes to sleep stops the work. Returns how to let go. */
function keepAwake(): () => void {
  let done = false
  let lock: WakeLockSentinel | undefined
  navigator.wakeLock?.request('screen').then(
    (l) => {
      if (done) void l.release()
      else lock = l
    },
    () => {},
  )
  return () => {
    done = true
    void lock?.release()
    lock = undefined
  }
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
