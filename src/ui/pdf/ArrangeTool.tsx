import { ChevronLeft, ChevronRight, RotateCw, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import type { OpenPdf } from '../../pdf/open'
import { arrange } from '../../pdf/tools'
import { Busy } from '../common'
import { PageThumb, PickPdf, Problem, unlockedNote, useRun, useSinglePdf } from './parts'
import { ResultView } from './ResultView'

export function ArrangeTool() {
  const { pdf, input } = useSinglePdf()
  return pdf ? <Arrange pdf={pdf} /> : <PickPdf input={input} hint="Urutkan, putar, atau hapus halaman PDF." />
}

interface Item {
  page: number
  turn: 0 | 90 | 180 | 270
}

function Arrange({ pdf }: { pdf: OpenPdf }) {
  const [history, setHistory] = useState<Item[][]>(() => [
    Array.from({ length: pdf.pageCount }, (_, page) => ({ page, turn: 0 as const })),
  ])
  const [active, setActive] = useState<number>()
  const { run, busy, error, result, clear } = useRun()
  const items = history[history.length - 1]
  const at = items.findIndex((item) => item.page === active)

  const change = (next: Item[]) => setHistory([...history, next])

  function moveTo(index: number) {
    const next = [...items]
    const [item] = next.splice(at, 1)
    next.splice(index, 0, item)
    change(next)
  }

  const save = () =>
    run('Menyusun halaman', async () => ({
      name: `${pdf.name} diatur`,
      file: await arrange([pdf.file], items.map((item) => ({ file: 0, ...item }))),
      note: pdf.wasLocked && unlockedNote,
    }))

  return (
    <>
      <main className="content">
        <Problem>{error}</Problem>
        <div className="select-row">
          <span>{at < 0 ? 'Ketuk halaman yang mau diatur' : `Halaman asli ${items[at].page + 1}`}</span>
          <button className="pill" disabled={history.length < 2} onClick={() => setHistory(history.slice(0, -1))}>
            <Undo2 size={16} aria-hidden /> Urungkan
          </button>
        </div>
        <ol className="pages">
          {items.map((item, i) => (
            <li key={item.page}>
              <button
                className="pick"
                aria-pressed={i === at}
                aria-label={`Posisi ${i + 1}, halaman asli ${item.page + 1}`}
                onClick={() => setActive(i === at ? undefined : item.page)}
              >
                <PageThumb pdf={pdf} index={item.page} turn={item.turn} />
              </button>
              <span className="page-number">{i + 1}</span>
            </li>
          ))}
        </ol>
      </main>
      {at >= 0 && (
        <div className="bar page-bar" role="toolbar" aria-label="Atur halaman terpilih">
          <button className="icon-button" aria-label="Pindahkan ke depan" disabled={at === 0} onClick={() => moveTo(at - 1)}>
            <ChevronLeft />
          </button>
          <label className="position">
            <span className="visually-hidden">Pindah ke posisi</span>
            <select value={at} onChange={(e) => moveTo(Number(e.target.value))}>
              {items.map((_, i) => (
                <option key={i} value={i}>
                  Posisi {i + 1}
                </option>
              ))}
            </select>
          </label>
          <button
            className="icon-button"
            aria-label="Pindahkan ke belakang"
            disabled={at === items.length - 1}
            onClick={() => moveTo(at + 1)}
          >
            <ChevronRight />
          </button>
          <button
            className="icon-button"
            aria-label="Putar ke kanan"
            onClick={() =>
              change(items.map((item, i) => (i === at ? { ...item, turn: ((item.turn + 90) % 360) as Item['turn'] } : item)))
            }
          >
            <RotateCw />
          </button>
          <button
            className="icon-button"
            aria-label="Hapus halaman"
            disabled={items.length === 1}
            onClick={() => change(items.filter((_, i) => i !== at))}
          >
            <Trash2 />
          </button>
        </div>
      )}
      <footer className="bar">
        <button className="button primary grow" disabled={history.length < 2} onClick={() => void save()}>
          Simpan PDF
        </button>
      </footer>
      {busy && <Busy>{busy}</Busy>}
      {result && <ResultView result={result} onClose={clear} />}
    </>
  )
}
