import { zip } from 'fflate'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { fileName } from '../../lib/pdf'
import type { OpenPdf } from '../../pdf/open'
import { arrange } from '../../pdf/tools'
import { Busy } from '../common'
import { Options, PageThumb, PickPdf, Problem, unlockedNote, useRun, useSinglePdf, type Part } from './parts'
import { ResultView } from './ResultView'

export function SplitTool() {
  const { pdf, input } = useSinglePdf()
  return pdf ? <Split pdf={pdf} /> : <PickPdf input={input} hint="Ambil beberapa halaman saja, atau pecah jadi banyak file." />
}

function Split({ pdf }: { pdf: OpenPdf }) {
  const [mode, setMode] = useState<'ambil' | 'pecah'>('ambil')
  const [chosen, setChosen] = useState<Set<number>>(new Set())
  const [every, setEvery] = useState(1)
  const { run, busy, error, result, clear } = useRun()
  const note = pdf.wasLocked && unlockedNote
  const parts = Math.ceil(pdf.pageCount / every)

  function toggle(index: number) {
    const next = new Set(chosen)
    if (!next.delete(index)) next.add(index)
    setChosen(next)
  }

  const take = () =>
    run('Mengambil halaman', async () => {
      const pages = [...chosen].sort((a, b) => a - b)
      const label = pages.length > 4 ? `${pages.length} halaman` : `hal ${pages.map((p) => p + 1).join(', ')}`
      return { name: `${pdf.name} ${label}`, file: await arrange([pdf.file], pages.map((page) => ({ file: 0, page }))), note }
    })

  const cut = () =>
    run('Memecah PDF', async (say) => {
      const files: Record<string, Uint8Array> = {}
      const made: Part[] = []
      for (let i = 0; i < parts; i++) {
        say(`Bagian ${i + 1} dari ${parts}`)
        const pages = Array.from({ length: Math.min(every, pdf.pageCount - i * every) }, (_, k) => i * every + k)
        const part = await arrange([pdf.file], pages.map((page) => ({ file: 0, page })))
        const number = String(i + 1).padStart(String(parts).length, '0')
        const name = `${pdf.name.slice(0, 80)} ${number}`
        files[fileName(name)] = new Uint8Array(await part.arrayBuffer())
        made.push({ name, file: part, pages: pages.length, cover: <PageThumb pdf={pdf} index={pages[0]} /> })
      }
      const packed = await new Promise<Uint8Array>((resolve, reject) =>
        // PDFs are packed already, so the zip only bundles them.
        zip(files, { level: 0 }, (e, data) => (e ? reject(e) : resolve(data))),
      )
      return {
        name: `${pdf.name} pecahan`,
        file: new Blob([packed as Uint8Array<ArrayBuffer>]),
        parts: made,
        note,
      }
    })

  return (
    <>
      <main className="content stack">
        <Problem>{error}</Problem>
        <Options
          legend="Mau diapain?"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'ambil', label: 'Ambil halaman' },
            { value: 'pecah', label: 'Pecah semua' },
          ]}
        />
        {mode === 'pecah' ? (
          <label className="field">
            Halaman per file
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={pdf.pageCount}
              defaultValue={1}
              onChange={(e) => setEvery(Math.min(pdf.pageCount, Math.max(1, Math.floor(e.target.valueAsNumber) || 1)))}
            />
          </label>
        ) : (
          <div className="select-row">
            <span>{chosen.size ? `${chosen.size} dipilih` : 'Tap halaman yang mau diambil'}</span>
            <button
              className="pill"
              onClick={() =>
                setChosen(chosen.size === pdf.pageCount ? new Set() : new Set(Array.from({ length: pdf.pageCount }, (_, i) => i)))
              }
            >
              {chosen.size === pdf.pageCount ? 'Kosongin' : 'Pilih semua'}
            </button>
          </div>
        )}
        <ol className="pages">
          {Array.from({ length: pdf.pageCount }, (_, i) => (
            <li key={i} className={mode === 'pecah' && Math.floor(i / every) % 2 ? 'odd' : undefined}>
              {mode === 'ambil' ? (
                <button className="pick" aria-pressed={chosen.has(i)} aria-label={`Halaman ${i + 1}`} onClick={() => toggle(i)}>
                  <PageThumb pdf={pdf} index={i} />
                  {chosen.has(i) && <Check className="tick" aria-hidden />}
                </button>
              ) : (
                <PageThumb pdf={pdf} index={i} />
              )}
              <span className="page-number">{mode === 'pecah' ? `File ${Math.floor(i / every) + 1}` : i + 1}</span>
            </li>
          ))}
        </ol>
      </main>
      <footer className="bar">
        {mode === 'ambil' ? (
          <button className="button primary grow" disabled={!chosen.size} onClick={() => void take()}>
            {chosen.size ? `Ambil ${chosen.size} halaman` : 'Ambil halaman'}
          </button>
        ) : (
          <button className="button primary grow" disabled={parts < 2} onClick={() => void cut()}>
            Pecah jadi {parts} file
          </button>
        )}
      </footer>
      {busy && <Busy>{busy}</Busy>}
      {result && <ResultView result={result} onClose={clear} />}
    </>
  )
}
