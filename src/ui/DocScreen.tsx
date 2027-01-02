import { ArrowLeft, Camera, ChevronLeft, ChevronRight, ImageDown, Images, ListOrdered, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { back, go } from '../lib/router'
import { deleteDoc, forgetPage, getDoc, removePage, restorePage, UNDO_MS, updateDoc } from '../lib/store'
import { BlobImage, Busy, FileButton, Sheet, useImport } from './common'
import { ExportSheet } from './ExportSheet'
import { ImageSheet, imageName } from './ImageSheet'

type Loaded = NonNullable<Awaited<ReturnType<typeof getDoc>>>

export function DocScreen({ docId }: { docId: string }) {
  const [data, setData] = useState<Loaded | null>()
  const [arranging, setArranging] = useState(false)
  const [sheet, setSheet] = useState<'export' | 'delete' | { saveImage: number }>()
  const { progress, error, importFiles } = useImport(docId)

  const reload = useCallback(
    () =>
      getDoc(docId).then(setData, (e) => {
        console.error(e)
        setData(null)
      }),
    [docId],
  )
  useEffect(() => {
    void reload()
  }, [reload])

  // Also after deleting a page in the editor, which comes back here.
  const deleted = data?.doc.deletedPage
  useEffect(() => {
    if (!deleted) return
    const left = deleted.at + UNDO_MS - Date.now()
    const timer = setTimeout(() => void forgetPage(docId).then(reload, console.error), Math.max(0, left))
    return () => clearTimeout(timer)
  }, [docId, deleted?.id, deleted?.at, reload])

  if (data === undefined) return <div className="screen" />
  if (data === null) {
    return (
      <div className="screen">
        <div className="empty">
          <h2>Dokumen tidak ditemukan</h2>
          <p>Mungkin sudah dihapus.</p>
          <button className="button primary" onClick={() => go({ screen: 'home' }, { replace: true })}>
            Kembali ke beranda
          </button>
        </div>
      </div>
    )
  }

  const { doc, pages } = data

  async function remove(pageId: string) {
    // A document can't be empty, so this is about the document.
    if (pages.length === 1) return setSheet('delete')
    await removePage(doc.id, pageId).catch(console.error)
    await reload()
  }

  async function undo() {
    await restorePage(doc.id).catch(console.error)
    await reload()
  }

  async function rename(name: string) {
    const clean = name.trim()
    if (!clean || clean === doc.name) return
    await updateDoc(doc.id, { name: clean })
    await reload()
  }

  async function shift(index: number, by: number) {
    const pageIds = pages.map((p) => p.id)
    const [moved] = pageIds.splice(index, 1)
    pageIds.splice(index + by, 0, moved)
    await updateDoc(doc.id, { pageIds })
    await reload()
  }

  return (
    <div className="screen">
      <header className="top">
        <button className="icon-button" aria-label="Kembali" onClick={() => back({ screen: 'home' })}>
          <ArrowLeft />
        </button>
        <input
          key={doc.name}
          className="doc-name"
          aria-label="Nama dokumen"
          defaultValue={doc.name}
          maxLength={100}
          enterKeyHint="done"
          onBlur={(e) => {
            if (!e.target.value.trim()) e.target.value = doc.name
            void rename(e.target.value)
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <button
          className="icon-button"
          aria-label="Atur halaman"
          aria-pressed={arranging}
          onClick={() => setArranging(!arranging)}
        >
          <ListOrdered />
        </button>
        <button className="icon-button" aria-label="Hapus dokumen" onClick={() => setSheet('delete')}>
          <Trash2 />
        </button>
      </header>

      <main className="content">
        {error && <p className="notice" role="alert">{error}</p>}
        <ol className="pages">
          {pages.map((page, i) => (
            <li key={page.id}>
              <button
                className="page"
                aria-label={`Edit halaman ${i + 1}`}
                onClick={() => go({ screen: 'edit', pageId: page.id, step: 'filter' })}
              >
                <BlobImage blob={page.thumb} alt="" />
              </button>
              {arranging ? (
                <div className="page-tools">
                  <button
                    className="icon-button"
                    aria-label={`Pindahkan halaman ${i + 1} ke depan`}
                    disabled={i === 0}
                    onClick={() => void shift(i, -1)}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Hapus halaman ${i + 1}`}
                    onClick={() => void remove(page.id)}
                  >
                    <Trash2 />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Pindahkan halaman ${i + 1} ke belakang`}
                    disabled={i === pages.length - 1}
                    onClick={() => void shift(i, 1)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              ) : (
                <div className="page-foot">
                  <span>{i + 1}</span>
                  <button
                    className="page-save"
                    aria-label={`Simpan halaman ${i + 1} sebagai gambar`}
                    onClick={() => setSheet({ saveImage: i })}
                  >
                    <ImageDown aria-hidden /> Gambar
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Hapus halaman ${i + 1}`}
                    onClick={() => void remove(page.id)}
                  >
                    <Trash2 />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
      </main>

      <footer className="bar">
        <FileButton className="tool" onFiles={(f) => void importFiles(f).then(reload)}>
          <Images aria-hidden /> Galeri
        </FileButton>
        <button className="tool" onClick={() => go({ screen: 'camera', docId: doc.id })}>
          <Camera aria-hidden /> Tambah
        </button>
        <button className="button primary grow" onClick={() => setSheet('export')}>
          Simpan sebagai PDF
        </button>
      </footer>

      {sheet === 'export' && <ExportSheet name={doc.name} pages={pages} onClose={() => setSheet(undefined)} />}
      {sheet === 'delete' && (
        <Sheet title="Hapus dokumen ini?" onClose={() => setSheet(undefined)}>
          <p>
            {pages.length === 1
              ? 'Dokumen ini hanya punya satu halaman. Halaman dan foto aslinya akan dihapus dari perangkat ini.'
              : `${pages.length} halaman dan foto aslinya akan dihapus dari perangkat ini.`}
          </p>
          <div className="sheet-actions">
            <form method="dialog">
              <button className="button">Batal</button>
            </form>
            <button
              className="button danger"
              onClick={() => void deleteDoc(doc.id).then(() => back({ screen: 'home' }))}
            >
              Hapus dokumen
            </button>
          </div>
        </Sheet>
      )}
      {typeof sheet === 'object' && (
        <ImageSheet
          name={imageName(doc.name, sheet.saveImage, pages.length)}
          page={pages[sheet.saveImage]}
          onClose={() => setSheet(undefined)}
        />
      )}
      <div role="status">
        {deleted && (
          <div className="undo" key={deleted.id}>
            <span>Halaman {deleted.index + 1} dihapus</span>
            <button className="pill" onClick={() => void undo()}>
              Urungkan
            </button>
          </div>
        )}
      </div>
      {progress && <Busy>{progress}</Busy>}
    </div>
  )
}
