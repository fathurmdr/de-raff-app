import { useEffect, useRef, useState } from 'react'
import type { OpenPdf } from '../../pdf/open'
import { paintWatermark, stampFlat, stampLayer, type Strength } from '../../pdf/stamp'
import { Busy } from '../common'
import { Options, PickPdf, Problem, SafeSwitch, today, unlockedNote, usePageImage, useRun, useSinglePdf } from './parts'
import { ResultView } from './ResultView'

export function WatermarkTool() {
  const { pdf, input } = useSinglePdf()
  return pdf ? (
    <Watermark pdf={pdf} />
  ) : (
    <PickPdf input={input} hint="Tulis dokumennya dipakai buat apa, biar salinannya susah disalahgunakan." />
  )
}

function Watermark({ pdf }: { pdf: OpenPdf }) {
  const [text, setText] = useState('')
  const [dated, setDated] = useState(true)
  const [strength, setStrength] = useState<Strength>('sedang')
  const [safe, setSafe] = useState(true)
  const { run, busy, error, result, clear } = useRun()
  const clean = text.trim()
  const full = [clean, dated && today()].filter(Boolean).join(', ')

  const start = () =>
    run('Memasang watermark', async (say) => {
      const pages = Array.from({ length: pdf.pageCount }, (_, i) => i)
      const paint = paintWatermark(full, strength)
      return {
        name: `${pdf.name} watermark`,
        file: safe
          ? await stampFlat(pdf, pages, paint, (done) => say(`Halaman ${done + 1} dari ${pages.length}`))
          : await stampLayer(pdf, pages, paint),
        note: (
          <>
            {safe
              ? 'Watermark-nya sudah menyatu sama halaman. Tetap bagikan seperlunya, karena gambar apa pun masih bisa diedit orang.'
              : 'Tanpa mode Aman, watermark ini gampang dihapus pakai editor PDF.'}{' '}
            {pdf.wasLocked && unlockedNote}
          </>
        ),
      }
    })

  return (
    <>
      <main className="content stack">
        <Problem>{error}</Problem>
        <Preview pdf={pdf} text={clean ? full : 'Hanya untuk pengajuan KPR'} strength={strength} />
        <label className="field">
          Tulisan
          <input
            value={text}
            maxLength={80}
            placeholder="Hanya untuk pengajuan KPR Bank X"
            enterKeyHint="done"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={dated} onChange={(e) => setDated(e.target.checked)} />
          Tambah tanggal hari ini
        </label>
        <Options
          legend="Ketebalan"
          value={strength}
          onChange={setStrength}
          options={[
            { value: 'tipis', label: 'Tipis' },
            { value: 'sedang', label: 'Sedang' },
            { value: 'tebal', label: 'Tebal' },
          ]}
        />
        <SafeSwitch on={safe} onChange={setSafe}>
          Watermark dilebur ke halaman biar susah dihapus. Teks di PDF jadi nggak bisa disalin.
        </SafeSwitch>
      </main>
      <footer className="bar">
        <button className="button primary grow" disabled={!clean} onClick={() => void start()}>
          {clean ? 'Pasang watermark' : 'Isi tulisannya dulu'}
        </button>
      </footer>
      {busy && <Busy>{busy}</Busy>}
      {result && <ResultView result={result} edit="Ubah" onClose={clear} />}
    </>
  )
}

function Preview({ pdf, text, strength }: { pdf: OpenPdf; text: string; strength: Strength }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const image = usePageImage(pdf, 0, 1000)
  useEffect(() => {
    if (!image) return
    let stopped = false
    void createImageBitmap(image).then((page) => {
      const canvas = ref.current
      if (!stopped && canvas) {
        canvas.width = page.width
        canvas.height = page.height
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(page, 0, 0)
        // Always the same wobble, so typing doesn't make the preview jump.
        let seed = 7
        paintWatermark(text, strength, () => (seed = (seed * 16807) % 2147483647) / 2147483647)(ctx, page.width, page.height, 0)
      }
      page.close()
    })
    return () => {
      stopped = true
    }
  }, [image, text, strength])
  return <canvas ref={ref} className="watermark-preview" role="img" aria-label="Contoh hasil di halaman 1" />
}
