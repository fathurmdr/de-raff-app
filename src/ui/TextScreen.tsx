import { Camera, Copy, Share2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isOcrDownloaded, ocrDownloadSize, readText, type OcrProgress } from '../ocr'
import { detectPhoto, render } from '../imaging/client'
import { FULL_QUAD } from '../imaging/types'
import { back } from '../lib/router'
import { BlobImage, Sheet, useCopy } from './common'
import { PaperCamera } from './PaperCamera'

/** Takes a photo of a page and turns it into text. Nothing is saved. */
export function TextScreen() {
  const [progress, setProgress] = useState<string>()
  const [error, setError] = useState<string>()
  const [pages, setPages] = useState<Blob[]>()
  const [allowed, setAllowed] = useState(false)
  const [asking, setAsking] = useState(false)

  async function prepare(files: File[]) {
    if (!files.length) return
    setError(undefined)
    try {
      const ready: Blob[] = []
      for (const [i, photo] of files.entries()) {
        setProgress(files.length > 1 ? `Memproses foto ${i + 1} dari ${files.length}` : 'Memproses foto')
        const key = crypto.randomUUID()
        const corners = (await detectPhoto(key, photo)) ?? FULL_QUAD
        // Straight and evenly lit: that helps the reader more than anything else.
        const page = await render({ key, photo, corners, rotation: 0, filter: 'gray', maxSide: 2600, quality: 0.92 })
        ready.push(page.blob)
      }
      const downloaded = await isOcrDownloaded()
      setAllowed(downloaded)
      setAsking(!downloaded)
      setPages(ready)
    } catch (e) {
      console.error(e)
      setError('Foto nggak bisa dibuka. Coba pakai JPG atau PNG.')
    } finally {
      setProgress(undefined)
    }
  }

  if (!pages || !allowed) {
    return (
      <>
        <PaperCamera progress={progress} error={error} onFiles={prepare} />
        {asking && (
          <Sheet title="Download pembaca teks?" onClose={() => setAsking(false)}>
            <p>
              Ukurannya sekitar {Math.round(ocrDownloadSize / 1_000_000)} MB dan cukup sekali. Habis itu teksnya dibaca
              di perangkat ini, tanpa internet.
            </p>
            <div className="sheet-actions">
              <form method="dialog">
                <button className="button">Nanti aja</button>
              </form>
              <button
                className="button primary"
                onClick={() => {
                  setAsking(false)
                  setAllowed(true)
                }}
              >
                Download
              </button>
            </div>
          </Sheet>
        )}
      </>
    )
  }
  return <TextResult pages={pages} onRetake={() => setPages(undefined)} />
}

function TextResult({ pages, onRetake }: { pages: Blob[]; onRetake: () => void }) {
  const [progress, setProgress] = useState<OcrProgress>({ image: 0, done: 0 })
  const [failed, setFailed] = useState(false)
  const [text, setText] = useState<string>()
  const { copied, copy } = useCopy()

  useEffect(() => {
    const stop = new AbortController()
    readText(pages, (p) => !stop.signal.aborted && setProgress(p), stop.signal).then(
      (texts) => !stop.signal.aborted && setText(texts.filter(Boolean).join('\n\n')),
      (e) => {
        if (stop.signal.aborted) return
        console.error(e)
        setFailed(true)
      },
    )
    return () => stop.abort()
  }, [pages])

  const { download, image, done } = progress
  const status =
    download !== undefined
      ? `Download pembaca teks ${Math.round(download * 100)}%`
      : pages.length > 1
        ? `Membaca foto ${image + 1} dari ${pages.length}`
        : 'Membaca teks'

  return (
    <div className="screen">
      <header className="top">
        <button className="icon-button" aria-label="Tutup" onClick={() => back({ screen: 'home' })}>
          <X />
        </button>
        <p>{text && 'Cek dulu, bisa salah baca angka dan nama.'}</p>
      </header>
      <main className="text-result">
        <div className="text-photos">
          {pages.map((p, i) => (
            <BlobImage key={i} blob={p} alt={`Foto ${i + 1}`} />
          ))}
        </div>
        {failed ? (
          <div className="empty" role="alert">
            <h2>Teksnya gagal dibaca</h2>
            <p>Kalau ini pertama kali, pastiin internetnya nyala, lalu coba lagi.</p>
          </div>
        ) : text === undefined ? (
          <div className="empty" role="status">
            <p>{status}</p>
            <progress value={download ?? done} aria-label={status} />
          </div>
        ) : text === '' ? (
          <div className="empty" role="status">
            <h2>Nggak ada teks yang kebaca</h2>
            <p>Coba foto lagi dari lebih dekat, dengan cahaya yang cukup.</p>
          </div>
        ) : (
          <textarea
            aria-label="Teks dari foto"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
          />
        )}
      </main>
      <footer className="bar">
        <button className="tool" onClick={onRetake}>
          <Camera aria-hidden /> Foto lagi
        </button>
        {text && 'share' in navigator && (
          <button className="tool" onClick={() => void navigator.share({ text }).catch(() => {})}>
            <Share2 aria-hidden /> Bagikan
          </button>
        )}
        {text && (
          <button className="button primary grow" onClick={() => void copy(text)}>
            <Copy aria-hidden /> <span aria-live="polite">{copied ?? 'Salin teks'}</span>
          </button>
        )}
      </footer>
    </div>
  )
}
