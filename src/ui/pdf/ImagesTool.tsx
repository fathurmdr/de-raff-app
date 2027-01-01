import { ChevronLeft, ChevronRight, FileImage, Images, X } from 'lucide-react'
import { useState } from 'react'
import { buildPdf, type PaperSize } from '../../lib/pdf'
import { release, toBlob } from '../../pdf/open'
import { BlobImage, Busy, FileButton } from '../common'
import { Options, Problem, today, useRun } from './parts'
import { ResultView } from './ResultView'

interface Picture {
  id: string
  name: string
  result: Blob
  width: number
  height: number
}

const MAX_SIDE = 3000

/** Any picture the browser can open becomes an upright JPEG on white. */
async function prepare(file: File): Promise<Picture> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  const width = (canvas.width = Math.max(1, Math.round(bitmap.width * scale)))
  const height = (canvas.height = Math.max(1, Math.round(bitmap.height * scale)))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const result = await toBlob(canvas, 'image/jpeg', 0.9)
  release(canvas)
  return { id: crypto.randomUUID(), name: file.name, result, width, height }
}

export function ImagesTool() {
  const [pictures, setPictures] = useState<Picture[]>([])
  const [paper, setPaper] = useState<PaperSize>('a4')
  const [loading, setLoading] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const { run, busy, error, result, clear } = useRun()

  async function add(files: File[]) {
    setProblem(undefined)
    let failed = 0
    for (const [i, file] of files.entries()) {
      setLoading(`Membuka gambar ${i + 1} dari ${files.length}`)
      try {
        const picture = await prepare(file)
        setPictures((all) => [...all, picture])
      } catch (e) {
        console.error(e)
        failed++
      }
    }
    setLoading(undefined)
    if (failed) setProblem(`${failed} gambar nggak bisa dibuka. Coba pakai JPG atau PNG.`)
  }

  function move(index: number, by: number) {
    const next = [...pictures]
    const [picture] = next.splice(index, 1)
    next.splice(index + by, 0, picture)
    setPictures(next)
  }

  const build = () =>
    run('Membuat PDF', async () => {
      const name = pictures.length === 1 ? pictures[0].name.replace(/\.[^.]+$/, '') : `Gambar ${today()}`
      return { name, file: await buildPdf(name, pictures, paper) }
    })

  return (
    <>
      <main className="content stack">
        <Problem>{error ?? problem}</Problem>
        {pictures.length === 0 ? (
          <div className="empty">
            <FileImage size={56} strokeWidth={1.25} aria-hidden />
            <p>Pilih satu atau banyak gambar. Satu gambar jadi satu halaman.</p>
            <p className="quiet">Buat foto kertas, hasil Scan lebih rapi karena dilurusin dan dibersihin.</p>
          </div>
        ) : (
          <>
            <Options
              legend="Ukuran kertas"
              value={paper}
              onChange={setPaper}
              options={[
                { value: 'a4', label: 'A4' },
                { value: 'fit', label: 'Sesuai gambar' },
              ]}
            />
            <ol className="pages">
              {pictures.map((picture, i) => (
                <li key={picture.id}>
                  <span className="page">
                    <BlobImage blob={picture.result} alt={picture.name} />
                  </span>
                  <div className="page-tools">
                    <button className="icon-button" aria-label={`Majuin gambar ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ChevronLeft />
                    </button>
                    <button
                      className="icon-button"
                      aria-label={`Keluarin gambar ${i + 1}`}
                      onClick={() => setPictures(pictures.filter((p) => p !== picture))}
                    >
                      <X />
                    </button>
                    <button
                      className="icon-button"
                      aria-label={`Mundurin gambar ${i + 1}`}
                      disabled={i === pictures.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ChevronRight />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </main>
      <footer className="bar">
        <FileButton className={pictures.length ? 'tool' : 'button primary grow'} onFiles={(f) => void add(f)}>
          <Images aria-hidden /> {pictures.length ? 'Tambah' : 'Pilih gambar'}
        </FileButton>
        {pictures.length > 0 && (
          <button className="button primary grow" onClick={() => void build()}>
            Jadiin PDF
          </button>
        )}
      </footer>
      {(loading ?? busy) && <Busy>{loading ?? busy}</Busy>}
      {result && <ResultView result={result} onClose={clear} />}
    </>
  )
}
