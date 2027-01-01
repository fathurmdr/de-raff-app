import { FileImage, Images, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { canMakeWebp, convert, openPicture, type Format, type Picture } from '../../pdf/pictures'
import { BlobImage, Busy, FileButton } from '../common'
import { SAVED_WHERE } from '../FileActions'
import { fileSize, Options, Problem, today, useRun, zipFiles, type Result } from './parts'
import { ResultView } from './ResultView'
import { startTarget, targetBytes, targetLabel, TargetSize, type Target } from './TargetSize'

export const ShrinkPicturesTool = () => <PictureTool shrink />
export const ConvertPicturesTool = () => <PictureTool />

const LABEL: Record<Format, string> = { jpg: 'JPG', png: 'PNG', webp: 'WebP' }
const ABOUT: Record<Format, string> = {
  jpg: 'Diterima hampir semua situs. Bagian transparan menjadi putih.',
  png: 'Mendukung transparansi, tetapi ukuran filenya besar.',
  webp: 'Lebih kecil dari JPG, tetapi belum diterima semua situs.',
}

/** Changes the format or the size of pictures. Both tools are the same, apart from where they start. */
function PictureTool({ shrink = false }: { shrink?: boolean }) {
  const [pictures, setPictures] = useState<Picture[]>([])
  const [format, setFormat] = useState<Format>('jpg')
  const [webp, setWebp] = useState(true)
  const [limited, setLimited] = useState(shrink)
  /** Empty until something was typed or dragged, so the start value follows the pictures. */
  const [typed, setTyped] = useState<Target>()
  const [loading, setLoading] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const { run, busy, error, result, clear } = useRun()
  useEffect(() => void canMakeWebp().then(setWebp), [])

  const largest = Math.max(0, ...pictures.map((p) => p.file.size))
  const target = typed ?? startTarget(largest)
  const most = targetBytes(target)

  async function add(files: File[]) {
    setProblem(undefined)
    let failed = 0
    for (const [i, file] of files.entries()) {
      setLoading(`Membuka gambar ${i + 1} dari ${files.length}`)
      try {
        const picture = await openPicture(file)
        setPictures((all) => [...all, picture])
      } catch (e) {
        console.error(e)
        failed++
      }
    }
    setLoading(undefined)
    if (failed) setProblem(`${failed} gambar tidak bisa dibuka. Coba JPG atau PNG.`)
  }

  const start = () =>
    run('Memproses gambar', async (say): Promise<Result> => {
      const limit = limited ? most : undefined
      const made = []
      const names = new Set<string>()
      for (const [i, picture] of pictures.entries()) {
        if (pictures.length > 1) say(`Gambar ${i + 1} dari ${pictures.length}`)
        const { file, width, height, fits } = await convert(picture, format, limit)
        let name = shrink ? `${picture.name} kecil` : picture.name
        for (let n = 2; names.has(name); n++) name = `${shrink ? `${picture.name} kecil` : picture.name} ${n}`
        names.add(name)
        const before = fileSize(picture.file.size)
        const after = fileSize(file.size)
        made.push({
          name,
          file,
          format,
          fits,
          summary: `${before === after ? after : `${before} jadi ${after}`}, ${width} x ${height} piksel`,
          cover: <BlobImage blob={picture.thumb} alt="" />,
        })
      }
      const missed = made.filter((m) => !m.fits).length
      const miss =
        missed > 0 &&
        `${made.length > 1 ? `${missed} gambar` : 'Gambar ini'} tidak bisa sampai ${targetLabel(target)}. Ini ukuran terkecil yang bisa dibuat.`
      if (made.length === 1) return { ...made[0], warning: miss, note: SAVED_WHERE }
      return {
        name: `Gambar ${today()}`,
        file: await zipFiles(made),
        parts: made,
        warning: miss,
        partNote: SAVED_WHERE,
      }
    })

  return (
    <>
      <main className="content stack">
        <Problem>{error ?? problem}</Problem>
        {pictures.length === 0 ? (
          <div className="empty">
            <FileImage size={56} strokeWidth={1.25} aria-hidden />
            <p>{shrink ? 'Pilih gambar yang mau dikompres' : 'Ubah gambar ke JPG, PNG, atau WebP'}</p>
          </div>
        ) : (
          <>
            <ul className="picture-row">
              {pictures.map((picture) => (
                <li key={picture.id}>
                  <BlobImage blob={picture.thumb} alt={picture.name} />
                  <button
                    className="icon-button"
                    aria-label={`Hapus ${picture.name}`}
                    onClick={() => setPictures(pictures.filter((p) => p !== picture))}
                  >
                    <X />
                  </button>
                  <span>{fileSize(picture.file.size)}</span>
                </li>
              ))}
            </ul>
            {shrink && <TargetSize value={target} size={largest} each={pictures.length > 1} onChange={setTyped} />}
            <div className="stack-tight">
              <Options
                legend="Format hasil"
                value={format}
                onChange={setFormat}
                options={(['jpg', 'png', 'webp'] as const).filter((f) => f !== 'webp' || webp).map((value) => ({ value, label: LABEL[value] }))}
              />
              <p className="quiet">{ABOUT[format]}</p>
              {!webp && <p className="quiet">Browser ini belum bisa membuat WebP.</p>}
            </div>
            {!shrink && (
              <>
                <label className="check">
                  <input type="checkbox" checked={limited} onChange={(e) => setLimited(e.target.checked)} />
                  Batasi ukuran file
                </label>
                {limited && <TargetSize value={target} size={largest} each={pictures.length > 1} onChange={setTyped} />}
              </>
            )}
          </>
        )}
      </main>
      <footer className="bar">
        <FileButton className={pictures.length ? 'tool' : 'button primary grow'} onFiles={(f) => void add(f)}>
          <Images aria-hidden /> {pictures.length ? 'Tambah' : 'Pilih gambar'}
        </FileButton>
        {pictures.length > 0 && (
          <button className="button primary grow" disabled={limited && !most} onClick={() => void start()}>
            {shrink ? 'Kompres' : `Ubah ke ${LABEL[format]}`}
          </button>
        )}
      </footer>
      {(loading ?? busy) && <Busy>{loading ?? busy}</Busy>}
      {result && <ResultView result={result} edit="Ubah" onClose={clear} />}
    </>
  )
}
