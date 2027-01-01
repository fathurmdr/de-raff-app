import { Download, Share2 } from 'lucide-react'
import { useState } from 'react'
import { download } from '../lib/pdf'

/** iPhones and iPads. Safari there can only reach the photo library through the share sheet. */
export const isApplePhone =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)

/** Save and share buttons for a finished file. Without a file yet, saving is disabled. */
export function FileActions({ file, label }: { file?: File; label: string }) {
  const [failed, setFailed] = useState(false)
  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }))

  async function share() {
    try {
      await navigator.share({ files: [file!] })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      console.error(e)
      setFailed(true)
    }
  }

  return (
    <>
      {failed && <p role="alert">Nggak bisa dibagikan dari browser ini. Simpan filenya dulu.</p>}
      <div className="sheet-actions">
        {canShare && (
          <button className="button" onClick={() => void share()}>
            <Share2 aria-hidden /> Bagikan
          </button>
        )}
        <button className="button primary" disabled={!file} onClick={() => download(file!)}>
          <Download aria-hidden /> {label}
        </button>
      </div>
    </>
  )
}
