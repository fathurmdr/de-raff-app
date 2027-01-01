import { ChevronLeft, ChevronRight, Copy, PenLine, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { OpenPdf } from '../../pdf/open'
import type { Signature } from '../../pdf/signature'
import { paintSignature, stampFlat, stampLayer, type Spot } from '../../pdf/stamp'
import { Busy, Sheet } from '../common'
import { PickPdf, Problem, SafeSwitch, today, unlockedNote, usePageImage, useRun, useSinglePdf } from './parts'
import { ResultView } from './ResultView'
import { SignaturePad } from './SignaturePad'

export function SignTool() {
  const { pdf, input } = useSinglePdf()
  return pdf ? <Sign pdf={pdf} /> : <PickPdf input={input} hint="Tanda tangan pakai jari, atau ambil dari foto tanda tangan di kertas." />
}

const START: Spot = { x: 0.55, y: 0.72, w: 0.32 }

function Sign({ pdf }: { pdf: OpenPdf }) {
  const [signature, setSignature] = useState<Signature>()
  const [page, setPage] = useState(0)
  const [spots, setSpots] = useState<Record<number, Spot>>({})
  const [sheet, setSheet] = useState<'pad' | 'save'>()
  const [safe, setSafe] = useState(true)
  const [purpose, setPurpose] = useState(`${pdf.name}, ${today()}`)
  const { run, busy, error, result, clear } = useRun()
  const signed = Object.keys(spots).map(Number)
  const guard = safe ? purpose.trim() || undefined : undefined

  const save = () =>
    run('Memasang tanda tangan', async (say) => {
      const paint = (ctx: CanvasRenderingContext2D, width: number, height: number, index: number) =>
        paintSignature(signature!, spots[index], guard)(ctx, width, height, index)
      return {
        name: `${pdf.name} ttd`,
        file: safe
          ? await stampFlat(pdf, signed, paint, (done) => say(`Halaman ${done + 1} dari ${signed.length}`))
          : await stampLayer(pdf, signed, paint),
        note: (
          <>
            {safe
              ? 'Tanda tangannya sudah menyatu sama halaman. Tetap kirim ke orang yang kamu percaya, karena gambar apa pun masih bisa diedit.'
              : 'Tanpa mode Aman, tanda tangan ini gampang diambil dari PDF-nya.'}{' '}
            {pdf.wasLocked && unlockedNote}
          </>
        ),
      }
    })

  return (
    <>
      <main className="sign-main">
        <Problem>{error}</Problem>
        <PageStage
          key={page}
          pdf={pdf}
          page={page}
          signature={signature}
          spot={spots[page]}
          guard={guard}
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
          <button className="button primary grow" onClick={() => setSheet('pad')}>
            <PenLine aria-hidden /> Buat tanda tangan
          </button>
        ) : (
          <>
            <button className="tool" onClick={() => setSheet('pad')}>
              <PenLine aria-hidden /> Ganti
            </button>
            {!spots[page] ? (
              <button className="tool" onClick={() => setSpots({ ...spots, [page]: Object.values(spots)[0] ?? START })}>
                <PenLine aria-hidden /> Taruh sini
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
                    <Copy aria-hidden /> Semua hal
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

      {sheet === 'pad' && (
        <SignaturePad
          onClose={() => setSheet(undefined)}
          onDone={(made) => {
            setSignature(made)
            if (!signed.length) setSpots({ [page]: START })
            setSheet(undefined)
          }}
        />
      )}
      {sheet === 'save' && (
        <Sheet title={`Pasang di ${signed.length} halaman`} onClose={() => setSheet(undefined)}>
          <SafeSwitch on={safe} onChange={setSafe}>
            Dilebur ke halaman biar susah diambil orang. Teks di halaman itu jadi nggak bisa disalin.
          </SafeSwitch>
          {safe && (
            <label className="field">
              Tulisan kecil di atas tanda tangan
              <input value={purpose} maxLength={80} enterKeyHint="done" onChange={(e) => setPurpose(e.target.value)} />
              <small>Kalau tanda tangannya dipotong orang, tulisan ini ikut kebawa. Kosongin kalau nggak mau.</small>
            </label>
          )}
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
      {result && <ResultView result={result} edit="Geser posisi" onClose={clear} />}
    </>
  )
}

/** Shows the page exactly as it will be saved, with the signature to drag around. */
function PageStage(props: {
  pdf: OpenPdf
  page: number
  signature?: Signature
  spot?: Spot
  guard?: string
  onMove: (spot: Spot) => void
}) {
  const { pdf, page, signature, spot, guard, onMove } = props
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
    if (signature && spot) {
      let seed = 11
      paintSignature(signature, spot, guard, () => (seed = (seed * 16807) % 2147483647) / 2147483647)(ctx, el.width, el.height, page)
    }
  }, [bitmap, signature, spot, guard, page])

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
            aria-label="Tanda tangan. Geser, atau pakai tombol panah. Plus dan minus buat ukurannya."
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
