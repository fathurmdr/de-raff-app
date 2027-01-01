import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { closePdf, type OpenPdf } from '../../pdf/open'
import { arrange } from '../../pdf/tools'
import { Busy } from '../common'
import { fileSize, PageThumb, PdfButtons, PickPdf, Problem, unlockedNote, usePdfInput, useRun } from './parts'
import { ResultView } from './ResultView'

export function MergeTool() {
  const [files, setFiles] = useState<OpenPdf[]>([])
  const input = usePdfInput((pdf) => setFiles((all) => [...all, pdf]))
  const { run, busy, error, result, clear } = useRun()

  const open = useRef(files)
  useEffect(() => {
    open.current = files
  })
  useEffect(() => () => open.current.forEach(closePdf), [])

  if (!files.length) return <PickPdf input={input} multiple hint="Pilih dua PDF atau lebih. Urutannya bisa diatur habis ini." />

  function move(index: number, by: number) {
    const next = [...files]
    const [file] = next.splice(index, 1)
    next.splice(index + by, 0, file)
    setFiles(next)
  }

  const merge = () =>
    run('Menggabungkan', async () => ({
      name: `${files[0].name} gabungan`,
      file: await arrange(
        files.map((f) => f.file),
        files.flatMap((f, file) => Array.from({ length: f.pageCount }, (_, page) => ({ file, page }))),
      ),
      note: files.some((f) => f.wasLocked) && unlockedNote,
    }))

  return (
    <>
      <main className="content">
        <Problem>{error ?? input.error}</Problem>
        <ol className="file-list">
          {files.map((pdf, i) => (
            <li key={pdf.doc.fingerprints[0]! + i} className="file-row">
              <span className="doc-cover">
                <PageThumb pdf={pdf} index={0} />
              </span>
              <span className="doc-info">
                <strong>{pdf.name}</strong>
                <span>
                  {pdf.pageCount} halaman, {fileSize(pdf.file.size)}
                </span>
              </span>
              <span className="row-tools">
                <button className="icon-button" aria-label={`Naikin ${pdf.name}`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <ChevronUp />
                </button>
                <button
                  className="icon-button"
                  aria-label={`Turunin ${pdf.name}`}
                  disabled={i === files.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ChevronDown />
                </button>
                <button
                  className="icon-button"
                  aria-label={`Keluarin ${pdf.name}`}
                  onClick={() => {
                    closePdf(pdf)
                    setFiles(files.filter((f) => f !== pdf))
                  }}
                >
                  <X />
                </button>
              </span>
            </li>
          ))}
        </ol>
        {input.opening && <p role="status">Membuka file</p>}
      </main>
      <footer className="bar">
        <PdfButtons input={input} multiple />
        <button className="button primary grow" disabled={files.length < 2 || input.opening} onClick={() => void merge()}>
          {files.length < 2 ? 'Tambah satu lagi' : `Gabung ${files.length} file`}
        </button>
      </footer>
      {input.prompt}
      {busy && <Busy>{busy}</Busy>}
      {result && <ResultView result={result} onClose={clear} />}
    </>
  )
}
