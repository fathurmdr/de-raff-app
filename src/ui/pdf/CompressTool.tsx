import { useState } from 'react'
import type { OpenPdf } from '../../pdf/open'
import { flatFits, flattenTo } from '../../pdf/flatten'
import { compress, compressTo, type Level } from '../../pdf/tools'
import { Busy, Sheet } from '../common'
import { fileSize, Options, PageThumb, PickPdf, Problem, unlockedNote, useRun, useSinglePdf, type Result } from './parts'
import { ResultView } from './ResultView'
import { startTarget, targetBytes, targetLabel, TargetSize } from './TargetSize'

export function CompressTool() {
  const { pdf, input } = useSinglePdf()
  return pdf ? <Compress pdf={pdf} /> : <PickPdf input={input} hint="Paling ngaruh buat PDF yang isinya foto atau scan." />
}

function Compress({ pdf }: { pdf: OpenPdf }) {
  const [level, setLevel] = useState<Level>('seimbang')
  const [mode, setMode] = useState<'batas' | 'kualitas'>('batas')
  const [target, setTarget] = useState(() => startTarget(pdf.file.size))
  /** The smallest file with its text kept, when that is still too large. */
  const [short, setShort] = useState<Blob>()
  const { run, busy, error, result, clear, show } = useRun()

  const limit = mode === 'batas' ? targetBytes(target) : undefined

  function done(file: Blob, flat = false): Result {
    const saved = Math.round((1 - file.size / pdf.file.size) * 100)
    const under = limit && pdf.file.size <= limit
    return {
      name: `${pdf.name} kecil`,
      file,
      summary:
        saved > 0
          ? `${fileSize(pdf.file.size)} jadi ${fileSize(file.size)}, lebih kecil ${saved}%`
          : `Tetap ${fileSize(file.size)}, ${under ? 'sudah di bawah batas' : 'file ini sudah padat'}`,
      warning: limit && file.size > limit && `Tidak bisa sampai ${targetLabel(target)}. Ini ukuran terkecil yang masih terbaca.`,
      note: (flat || pdf.wasLocked) && (
        <>
          {flat && 'Semua halaman sudah menjadi gambar, jadi teksnya tidak bisa disalin.'} {pdf.wasLocked && unlockedNote}
        </>
      ),
    }
  }

  const start = () =>
    run('Mengecilkan file', async (say) => {
      if (!limit) return done(await compress(pdf.file, level))
      const { made, fits } = await compressTo(pdf.file, limit, (n) => say(`Mencari kualitas terbaik (${n})`))
      if (fits) return done(made)
      say('Mencari cara lain')
      if (!(await flatFits(pdf, limit))) return done(made)
      setShort(made)
    })

  const flatten = () =>
    run('Mengubah halaman jadi gambar', async (say) =>
      done((await flattenTo(pdf, limit!, (i) => say(`Halaman ${i + 1} dari ${pdf.pageCount}`))).made, true),
    )

  return (
    <>
      <main className="content stack">
        <Problem>{error}</Problem>
        <div className="file-row">
          <span className="doc-cover">
            <PageThumb pdf={pdf} index={0} />
          </span>
          <span className="doc-info">
            <strong>{pdf.name}</strong>
            <span>
              {pdf.pageCount} halaman, {fileSize(pdf.file.size)}
            </span>
          </span>
        </div>
        <Options
          legend="Cara kompres"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'batas', label: 'Batas ukuran' },
            { value: 'kualitas', label: 'Pilih kualitas' },
          ]}
        />
        {mode === 'batas' ? (
          <TargetSize value={target} size={pdf.file.size} onChange={setTarget} />
        ) : (
          <Options
            legend="Seberapa kecil?"
            value={level}
            onChange={setLevel}
            options={[
              { value: 'ringan', label: 'Tanpa ubah gambar', about: 'Kualitas sama persis, hematnya biasanya sedikit.' },
              { value: 'seimbang', label: 'Seimbang', about: 'Gambar dikecilin, masih enak buat dicetak.' },
              { value: 'kecil', label: 'Paling kecil', about: 'Buat batas upload yang ketat. Tulisan kecil di scan bisa kurang tajam.' },
            ]}
          />
        )}
        <p className="quiet">Teks asli di PDF tetap tajam dan tetap bisa disalin.</p>
      </main>
      <footer className="bar">
        <button className="button primary grow" disabled={mode === 'batas' && !limit} onClick={() => void start()}>
          Kecilin
        </button>
      </footer>
      {short && (
        <Sheet title={`Tidak bisa sampai ${targetLabel(target)}`} onClose={() => setShort(undefined)}>
          <p>
            Ukuran terkecilnya {fileSize(short.size)}. Bisa lebih kecil kalau semua halaman diubah menjadi gambar, tetapi teksnya tidak bisa
            disalin lagi dan bisa kurang tajam.
          </p>
          <button
            className="button primary"
            onClick={() => {
              setShort(undefined)
              void flatten()
            }}
          >
            Ubah menjadi gambar
          </button>
          <button
            className="button"
            onClick={() => {
              setShort(undefined)
              show(done(short))
            }}
          >
            Simpan {fileSize(short.size)}
          </button>
        </Sheet>
      )}
      {busy && <Busy>{busy}</Busy>}
      {result && <ResultView result={result} edit="Ubah" onClose={clear} />}
    </>
  )
}
