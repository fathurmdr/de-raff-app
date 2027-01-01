import { useState } from 'react'
import type { OpenPdf } from '../../pdf/open'
import { compress, type Level } from '../../pdf/tools'
import { Busy } from '../common'
import { fileSize, Options, PageThumb, PickPdf, Problem, unlockedNote, useRun, useSinglePdf } from './parts'
import { ResultView } from './ResultView'

export function CompressTool() {
  const { pdf, input } = useSinglePdf()
  return pdf ? <Compress pdf={pdf} /> : <PickPdf input={input} hint="Paling ngaruh buat PDF yang isinya foto atau scan." />
}

function Compress({ pdf }: { pdf: OpenPdf }) {
  const [level, setLevel] = useState<Level>('seimbang')
  const { run, busy, error, result, clear } = useRun()

  const start = () =>
    run('Mengecilkan file', async () => {
      const file = await compress(pdf.file, level)
      const saved = Math.round((1 - file.size / pdf.file.size) * 100)
      return {
        name: `${pdf.name} kecil`,
        file,
        summary:
          saved > 0
            ? `${fileSize(pdf.file.size)} jadi ${fileSize(file.size)}, lebih kecil ${saved}%`
            : `Tetap ${fileSize(file.size)}, file ini sudah padat`,
        note: pdf.wasLocked && unlockedNote,
      }
    })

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
          legend="Seberapa kecil?"
          value={level}
          onChange={setLevel}
          options={[
            { value: 'ringan', label: 'Tanpa ubah gambar', about: 'Kualitas sama persis, hematnya biasanya sedikit.' },
            { value: 'seimbang', label: 'Seimbang', about: 'Gambar dikecilin, masih enak buat dicetak.' },
            { value: 'kecil', label: 'Paling kecil', about: 'Buat batas upload yang ketat. Tulisan kecil di scan bisa kurang tajam.' },
          ]}
        />
        <p className="quiet">Teks asli di PDF tetap tajam dan tetap bisa disalin.</p>
      </main>
      <footer className="bar">
        <button className="button primary grow" onClick={() => void start()}>
          Kecilin
        </button>
      </footer>
      {busy && <Busy>{busy}</Busy>}
      {result && <ResultView result={result} onClose={clear} />}
    </>
  )
}
