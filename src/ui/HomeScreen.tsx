import { Images, QrCode, ScanLine, ScanText, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { go } from '../lib/router'
import { deleteAllDocs, listDocs } from '../lib/store'
import { DocMenu, UndoDelete, useDelete } from './DeleteDoc'
import { BlobImage, Busy, FileButton, Sheet, useImport } from './common'
import { TabBar } from './TabBar'
import { VersionInfo } from './VersionInfo'

type Item = Awaited<ReturnType<typeof listDocs>>[number]

const dateFormat = new Intl.DateTimeFormat('id', { day: 'numeric', month: 'short', year: 'numeric' })

export function HomeScreen() {
  const [items, setItems] = useState<Item[]>()
  const [loadError, setLoadError] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [deleteError, setDeleteError] = useState(false)
  const { progress, error, importFiles } = useImport()

  const load = useCallback(
    () =>
      listDocs().then(setItems, (e) => {
        console.error(e)
        setLoadError(true)
      }),
    [],
  )
  useEffect(() => void load(), [load])
  const deletion = useDelete(load)

  async function deleteAll() {
    try {
      await deleteAllDocs()
      deletion.forget()
      setItems([])
      setConfirming(false)
    } catch (e) {
      console.error(e)
      setDeleteError(true)
    }
  }

  return (
    <div className="screen">
      <header className="home-head">
        <img src="/icon.svg" alt="" width="36" height="36" />
        <h1>De Raff</h1>
      </header>

      <main className="content">
        <div className="camera-actions">
          <button className="action primary" onClick={() => go({ screen: 'camera' })}>
            <ScanLine aria-hidden />
            <span>
              <strong>Scan dokumen</strong>
              <span>Foto kertas jadi PDF yang rapi</span>
            </span>
          </button>
          <button className="action" onClick={() => go({ screen: 'qr' })}>
            <QrCode aria-hidden />
            <strong>QR &amp; barcode</strong>
          </button>
          <button className="action" onClick={() => go({ screen: 'text' })}>
            <ScanText aria-hidden />
            <strong>Ambil teks</strong>
          </button>
        </div>

        <div className="section-head">
          <h2>Dokumen</h2>
          <FileButton className="icon-button" label="Bikin dokumen dari galeri" onFiles={(f) => void importFiles(f)}>
            <Images aria-hidden />
          </FileButton>
          {items && items.length > 0 && (
            <button
              className="icon-button"
              aria-label="Hapus semua dokumen"
              onClick={() => {
                setDeleteError(false)
                setConfirming(true)
              }}
            >
              <Trash2 />
            </button>
          )}
        </div>
        {loadError && (
          <p className="notice" role="alert">
            Penyimpanan browser nggak bisa dibuka. Kalau lagi pakai mode privat, coba buka di jendela biasa.
          </p>
        )}
        {error && <p className="notice" role="alert">{error}</p>}
        {items?.length === 0 && (
          <p className="quiet">
            Hasil scan bakal muncul di sini. Semua diproses di perangkat ini, nggak ada yang di-upload.
          </p>
        )}
        {items && items.length > 0 && (
          <ul className="doc-list">
            {items.map(({ doc, cover }) => (
              <li key={doc.id} className="doc-item">
                <button className="doc-row" onClick={() => go({ screen: 'doc', docId: doc.id })}>
                  <span className="doc-cover">
                    <BlobImage blob={cover} alt="" />
                  </span>
                  <span className="doc-info">
                    <strong>{doc.name}</strong>
                    <span>
                      {doc.pageIds.length} halaman, {dateFormat.format(doc.updatedAt)}
                    </span>
                  </span>
                </button>
                <DocMenu name={doc.name} onDelete={() => void deletion.remove(doc)} />
              </li>
            ))}
          </ul>
        )}
        <VersionInfo />
      </main>

      <TabBar />
      {confirming && (
        <Sheet title="Hapus semua dokumen?" onClose={() => setConfirming(false)}>
          <p>
            {items?.length} dokumen dan semua foto aslinya bakal hilang dari perangkat ini, dan nggak bisa dibalikin.
          </p>
          {deleteError && <p role="alert">Gagal dihapus. Coba lagi.</p>}
          <div className="sheet-actions">
            <form method="dialog">
              <button className="button">Batal</button>
            </form>
            <button className="button danger" onClick={() => void deleteAll()}>
              Hapus semua
            </button>
          </div>
        </Sheet>
      )}
      <UndoDelete deletion={deletion} />
      {progress && <Busy>{progress}</Busy>}
    </div>
  )
}
