import { ChevronLeft, ChevronRight, Copy, PenLine, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { saveSignature } from '../../lib/signatures'
import { toBlob, type OpenPdf } from '../../pdf/open'
import { fromImage, type Signature } from '../../pdf/signature'
import { paintSignature, stampFlat, stampLayer, type Spot } from '../../pdf/stamp'
import { Busy, Sheet } from '../common'
import { PickPdf, Problem, SafeSwitch, Switch, unlockedNote, usePageImage, useRun, useSinglePdf } from './parts'
import { ResultView } from './ResultView'
import { SavedSignatures, useSavedSignatures } from './SavedSignatures'
import { SignaturePad } from './SignaturePad'

export function SignTool() {
  const { pdf, input } = useSinglePdf()
  const { saved, reload } = useSavedSignatures()
  const [managing, setManaging] = useState(false)
  if (pdf) return <Sign pdf={pdf} />
  return (
    <>
      <PickPdf input={input} hint="Gambar tanda tangan di layar atau ambil dari foto.">
        {saved.length > 0 && (
          <button className="pill" onClick={() => setManaging(true)}>
            Tanda tangan tersimpan
          </button>
        )}
      </PickPdf>
      {managing && <SavedSignatures saved={saved} onChange={reload} onClose={() => setManaging(false)} />}
    </>
  )
}

const START: Spot = { x: 0.55, y: 0.72, w: 0.32 }

function Sign({ pdf }: { pdf: OpenPdf }) {
  const [signature, setSignature] = useState<Signature>()
  const [page, setPage] = useState(0)
  const [spots, setSpots] = useState<Record<number, Spot>>({})
  const [sheet, setSheet] = useState<'saved' | 'pad' | 'save'>()
  const [safe, setSafe] = useState(true)
  const [sealed, setSealed] = useState(true)
  const { saved, reload } = useSavedSignatures()
  const [notKept, setNotKept] = useState(false)
  const { run, busy, error, result, clear } = useRun()
  const signed = Object.keys(spots).map(Number)

  const choose = () => setSheet(saved.length ? 'saved' : 'pad')
  function use(made: Signature) {
    setSignature(made)
    if (!signed.length) setSpots({ [page]: START })
    setSheet(undefined)
  }

  const save = () =>
    run('Memasang tanda tangan', async (say) => {
      const paint = (ctx: CanvasRenderingContext2D, width: number, height: number, index: number) =>
        paintSignature(signature!, spots[index])(ctx, width, height, index)
      const stamped = safe
        ? await stampFlat(pdf, signed, paint, (done) => say(`Halaman ${done + 1} dari ${signed.length}`))
        : await stampLayer(pdf, signed, paint)
      if (sealed) say('Memasang segel digital')
      return {
        name: `${pdf.name} ttd`,
        file: sealed ? await (await import('../../pdf/seal')).seal(stamped) : stamped,
        note: (
          <>
            {safe
              ? 'Tanda tangan sudah menyatu dengan halaman, tetapi gambar tetap bisa diedit. Kirim hanya ke orang yang kamu percaya.'
              : 'Tanpa Mode Aman, tanda tangan mudah diambil dari PDF ini.'}{' '}
            {sealed && 'Segel digital terpasang dan rusak kalau file ini diubah atau diproses lagi.'}{' '}
            {pdf.wasLocked && unlockedNote}
          </>
        ),
      }
    })

  return (
    <>
      <main className="sign-main">
        <Problem>{error ?? (notKept && 'Tanda tangan bisa dipakai, tetapi tidak bisa disimpan di browser ini.')}</Problem>
        <PageStage
          key={page}
          pdf={pdf}
          page={page}
          signature={signature}
          spot={spots[page]}
          onMove={(spot) => setSpots({ ...spots, [page]: spot })}
        />
        {pdf.pageCount > 1 && (
          <div className="pager">
            <button className="icon-button" aria-label="Halaman sebelumnya" disabled={page === 0} onClick={() => setPage(page - 1)}>
              <ChevronLeft />
            </button>
            <span>
              Halaman {page + 1} dari {pdf.pageCount}
            </span>
            <button
              className="icon-button"
              aria-label="Halaman berikutnya"
              disabled={page === pdf.pageCount - 1}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </main>
      <footer className="bar">
        {!signature ? (
          <button className="button primary grow" onClick={choose}>
            <PenLine aria-hidden /> Buat tanda tangan
          </button>
        ) : (
          <>
            <button className="tool" onClick={choose}>
              <PenLine aria-hidden /> Ganti
            </button>
            {!spots[page] ? (
              <button className="tool" onClick={() => setSpots({ ...spots, [page]: Object.values(spots)[0] ?? START })}>
                <PenLine aria-hidden /> Pasang di sini
              </button>
            ) : (
              <>
                {pdf.pageCount > 1 && (
                  <button
                    className="tool"
                    onClick={() =>
                      setSpots(Object.fromEntries(Array.from({ length: pdf.pageCount }, (_, i) => [i, spots[page]])))
                    }
                  >
                    <Copy aria-hidden /> Semua halaman
                  </button>
                )}
                <button
                  className="tool"
                  onClick={() => {
                    const { [page]: _, ...rest } = spots
                    setSpots(rest)
                  }}
                >
                  <Trash2 aria-hidden /> Hapus
                </button>
              </>
            )}
            <button className="button primary grow" disabled={!signed.length} onClick={() => setSheet('save')}>
              Lanjut
            </button>
          </>
        )}
      </footer>

      {sheet === 'saved' && (
        <SavedSignatures
          saved={saved}
          onPick={(s) => void fromImage(s.image).then(use, console.error)}
          onNew={() => setSheet('pad')}
          onChange={reload}
          onClose={() => setSheet(undefined)}
        />
      )}
      {sheet === 'pad' && (
        <SignaturePad
          onClose={() => setSheet(undefined)}
          onDone={(made, keep) => {
            use(made)
            setNotKept(false)
            if (!keep) return
            toBlob(made, 'image/png')
              .then(saveSignature)
              .then(reload)
              .catch((e) => {
                console.error(e)
                setNotKept(true)
              })
          }}
        />
      )}
      {sheet === 'save' && (
        <Sheet title={`Pasang di ${signed.length} halaman`} onClose={() => setSheet(undefined)}>
          <SafeSwitch on={safe} onChange={setSafe}>
            Tanda tangan jadi lebih sulit diambil orang lain. Teks di halaman itu tidak bisa disalin lagi.
          </SafeSwitch>
          <Switch title="Segel digital" on={sealed} onChange={setSealed}>
            Perubahan setelah ini bisa diketahui lewat Cek keaslian.
          </Switch>
          <button
            className="button primary"
            onClick={() => {
              setSheet(undefined)
              void save()
            }}
          >
            Pasang tanda tangan
          </button>
        </Sheet>
      )}
      {busy && <Busy>{busy}</Busy>}
      {result && <ResultView result={result} edit="Ubah posisi" onClose={clear} />}
    </>
  )
}

/** Shows the page exactly as it will be saved, with the signature to drag around. */
function PageStage(props: {
  pdf: OpenPdf
  page: number
  signature?: Signature
  spot?: Spot
  onMove: (spot: Spot) => void
}) {
  const { pdf, page, signature, spot, onMove } = props
  const canvas = useRef<HTMLCanvasElement>(null)
  const grip = useRef<{ x: number; y: number; from: Spot; resize: boolean }>(undefined)
  const image = usePageImage(pdf, page, 1400)
  const [bitmap, setBitmap] = useState<ImageBitmap>()

  useEffect(() => {
    if (!image) return
    let made: ImageBitmap | undefined
    let stopped = false
    void createImageBitmap(image).then((b) => {
      if (stopped) return b.close()
      made = b
      setBitmap(b)
    })
    return () => {
      stopped = true
      made?.close()
    }
  }, [image])

  useEffect(() => {
    const el = canvas.current
    if (!el || !bitmap) return
    if (el.width !== bitmap.width) el.width = bitmap.width
    if (el.height !== bitmap.height) el.height = bitmap.height
    const ctx = el.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    if (signature && spot) paintSignature(signature, spot)(ctx, el.width, el.height, page)
  }, [bitmap, signature, spot, page])

  /** Height as a fraction of the page height. */
  const tall = (w: number) => (signature && bitmap ? (w * bitmap.width * signature.height) / (signature.width * bitmap.height) : 0)
  const limit = (next: Spot) => {
    // Never wider than the page, nor taller.
    const w = Math.min(Math.max(next.w, 0.08), 1, tall(1) > 0 ? 1 / tall(1) : 1)
    onMove({ w, x: Math.min(Math.max(next.x, 0), 1 - w), y: Math.min(Math.max(next.y, 0), Math.max(0, 1 - tall(w))) })
  }

  const grab = (resize: boolean) => (e: PointerEvent<HTMLElement>) => {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    grip.current = { x: e.clientX, y: e.clientY, from: spot!, resize }
  }
  const drag = (e: PointerEvent<HTMLElement>) => {
    const g = grip.current
    if (!g || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    e.stopPropagation()
    const box = canvas.current!.getBoundingClientRect()
    const dx = (e.clientX - g.x) / box.width
    const dy = (e.clientY - g.y) / box.height
    limit(g.resize ? { ...g.from, w: Math.min(g.from.w + dx, 1 - g.from.x) } : { ...g.from, x: g.from.x + dx, y: g.from.y + dy })
  }
  function nudge(e: KeyboardEvent) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (step) limit({ ...spot!, x: spot!.x + step[0] * 0.01, y: spot!.y + step[1] * 0.01 })
    else if (e.key === '+' || e.key === '=') limit({ ...spot!, w: spot!.w + 0.02 })
    else if (e.key === '-') limit({ ...spot!, w: spot!.w - 0.02 })
    else return
    e.preventDefault()
  }

  return (
    <div className="stage">
      <div className="stage-page" style={{ aspectRatio: bitmap ? `${bitmap.width} / ${bitmap.height}` : '1 / 1.414' }}>
        <canvas ref={canvas} role="img" aria-label={`Halaman ${page + 1}`} />
        {signature && spot && bitmap && (
          <button
            className="placed"
            aria-label="Tanda tangan. Geser, atau pakai tombol panah. Plus dan minus untuk mengubah ukuran."
            style={{
              left: `${spot.x * 100}%`,
              top: `${spot.y * 100}%`,
              width: `${spot.w * 100}%`,
              height: `${tall(spot.w) * 100}%`,
            }}
            onPointerDown={grab(false)}
            onPointerMove={drag}
            onKeyDown={nudge}
          >
            <span className="resize" aria-hidden onPointerDown={grab(true)} onPointerMove={drag} />
          </button>
        )}
      </div>
    </div>
  )
}
