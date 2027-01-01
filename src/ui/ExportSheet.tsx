import { useEffect, useState } from 'react'
import { buildPdf, type PaperSize } from '../lib/pdf'
import type { Page } from '../lib/store'
import { Sheet } from './common'
import { FileActions } from './FileActions'

const sizeFormat = new Intl.NumberFormat('id', { maximumFractionDigits: 1 })

export function ExportSheet({ name, pages, onClose }: { name: string; pages: Page[]; onClose: () => void }) {
  const [paper, setPaper] = useState<PaperSize>('a4')
  const [file, setFile] = useState<File>()
  const [error, setError] = useState<string>()

  // Built ahead of the tap: phones only allow sharing right after a tap, with no waiting in between.
  useEffect(() => {
    let stopped = false
    setFile(undefined)
    setError(undefined)
    buildPdf(name, pages, paper).then(
      (f) => !stopped && setFile(f),
      (e) => {
        console.error(e)
        if (!stopped) setError('PDF gagal dibuat. Coba lagi.')
      },
    )
    return () => {
      stopped = true
    }
  }, [name, pages, paper])

  return (
    <Sheet title="Simpan atau bagikan PDF" onClose={onClose}>
      <fieldset className="choices">
        <legend>Ukuran kertas</legend>
        <label>
          <input type="radio" name="paper" checked={paper === 'a4'} onChange={() => setPaper('a4')} />
          A4
        </label>
        <label>
          <input type="radio" name="paper" checked={paper === 'fit'} onChange={() => setPaper('fit')} />
          Sesuai dokumen
        </label>
      </fieldset>
      <p role="status" className="quiet">
        {error ?? (file ? `${pages.length} halaman, ${sizeFormat.format(file.size / 1_000_000)} MB` : 'Menyiapkan PDF')}
      </p>
      <FileActions file={file} label="Simpan PDF" />
    </Sheet>
  )
}
