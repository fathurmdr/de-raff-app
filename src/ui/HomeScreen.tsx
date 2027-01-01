import { Camera, Images, ScanLine } from 'lucide-react'
import { useEffect, useState } from 'react'
import { go } from '../lib/router'
import { listDocs } from '../lib/store'
import { BlobImage, Busy, FileButton, useImport } from './common'

type Item = Awaited<ReturnType<typeof listDocs>>[number]

const dateFormat = new Intl.DateTimeFormat('id', { day: 'numeric', month: 'short', year: 'numeric' })

export function HomeScreen() {
  const [items, setItems] = useState<Item[]>()
  const [loadError, setLoadError] = useState(false)
  const { progress, error, importFiles } = useImport()

  useEffect(() => {
    listDocs().then(setItems, (e) => {
      console.error(e)
      setLoadError(true)
    })
  }, [])

  return (
    <div className="screen">
      <header className="home-head">
        <img src="/icon.svg" alt="" width="36" height="36" />
        <h1>De Raff</h1>
      </header>

      <main className="content">
        {loadError && (
          <p className="notice" role="alert">
            Penyimpanan browser nggak bisa dibuka. Kalau lagi pakai mode privat, coba buka di jendela biasa.
          </p>
        )}
        {error && <p className="notice" role="alert">{error}</p>}
        {items?.length === 0 && (
          <div className="empty">
            <ScanLine size={56} strokeWidth={1.25} aria-hidden />
            <h2>Belum ada dokumen</h2>
            <p>Foto kertasnya, nanti tepinya dicari, dilurusin, dan dibersihin otomatis.</p>
            <p className="quiet">Semua diproses di perangkat ini. Nggak ada yang di-upload.</p>
          </div>
        )}
        {items && items.length > 0 && (
          <ul className="doc-list">
            {items.map(({ doc, cover }) => (
              <li key={doc.id}>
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
              </li>
            ))}
          </ul>
        )}
      </main>

      <footer className="bar">
        <FileButton className="button" onFiles={(f) => void importFiles(f)}>
          <Images aria-hidden /> Galeri
        </FileButton>
        <button className="button primary grow" onClick={() => go({ screen: 'camera' })}>
          <Camera aria-hidden /> Scan
        </button>
      </footer>
      {progress && <Busy>{progress}</Busy>}
    </div>
  )
}
