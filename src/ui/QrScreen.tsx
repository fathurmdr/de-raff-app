import { Copy, ExternalLink, Images } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { QrReader } from '../qr'
import { parseQr, type QrContent } from '../qr/parse'
import { CameraTop, useCamera, useFrames, Viewfinder } from './camera'
import { Busy, FileButton, Sheet, useCopy } from './common'

export function QrScreen() {
  const camera = useCamera({ width: 1920, height: 1080 })
  const reader = useRef<QrReader>(null)
  const [text, setText] = useState<string>()
  const [message, setMessage] = useState<string>()
  const [reading, setReading] = useState(false)

  useEffect(() => {
    const r = new QrReader()
    reader.current = r
    return () => r.close()
  }, [])

  function show(found: string) {
    navigator.vibrate?.(40)
    setMessage(undefined)
    setText(found)
  }

  useFrames(camera, {
    active: text === undefined && !reading,
    maxSide: 1280,
    pause: 100,
    onFrame: async (frame) => {
      const found = await reader.current?.read(frame).catch((e) => {
        console.error(e)
        setMessage('Pembaca QR gagal jalan. Tutup, lalu buka lagi.')
        return null
      })
      if (found) show(found)
    },
  })

  async function readPhoto([photo]: File[]) {
    if (!photo) return
    setReading(true)
    try {
      const found = await reader.current!.read(photo)
      if (found) show(found)
      else setMessage('Nggak ada QR di foto itu. Coba foto yang lebih dekat.')
    } catch (e) {
      console.error(e)
      setMessage('Foto nggak bisa dibuka. Coba pakai JPG atau PNG.')
    } finally {
      setReading(false)
    }
  }

  return (
    <div className="screen dark camera">
      <CameraTop camera={camera} />
      <Viewfinder
        camera={camera}
        hint={message ?? (camera.blocked ? '' : 'Arahin ke kode QR')}
        onFiles={(f) => void readPhoto(f)}
      >
        <div className="aim" aria-hidden />
      </Viewfinder>
      <footer className="bar">
        <FileButton className="button grow" single onFiles={(f) => void readPhoto(f)}>
          <Images aria-hidden /> Baca dari galeri
        </FileButton>
      </footer>
      {text !== undefined && <QrSheet text={text} onClose={() => setText(undefined)} />}
      {reading && <Busy>Membaca foto</Busy>}
    </div>
  )
}

const TITLES: Record<QrContent['kind'], string> = {
  link: 'Link',
  contact: 'Kontak',
  wifi: 'Wi-Fi',
  payment: 'Kode pembayaran',
  text: 'Isi QR',
}

const rupiah = new Intl.NumberFormat('id', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })

function QrSheet({ text, onClose }: { text: string; onClose: () => void }) {
  const content = parseQr(text)
  const { copied, copy } = useCopy()
  const copyable = content.kind === 'wifi' ? content.password : text
  const copyLabel = content.kind === 'wifi' ? 'Salin password' : 'Salin'

  return (
    <Sheet title={content.kind === 'payment' && content.qris ? 'QRIS' : TITLES[content.kind]} onClose={onClose}>
      {content.kind === 'link' && (
        <dl className="facts">
          <div>
            <dt>Situs yang bakal kebuka</dt>
            <dd>{content.host}</dd>
          </div>
        </dl>
      )}
      {content.kind === 'wifi' && (
        <dl className="facts">
          <div>
            <dt>Nama Wi-Fi</dt>
            <dd>{content.name}</dd>
          </div>
          <div>
            <dt>Password</dt>
            <dd>{content.password || 'Tanpa password'}</dd>
          </div>
        </dl>
      )}
      {content.kind === 'payment' && (
        <>
          <dl className="facts">
            <div>
              <dt>Penerima</dt>
              <dd>
                {content.merchant}
                {content.city && `, ${content.city}`}
              </dd>
            </div>
            {content.qris && Number(content.amount) > 0 && (
              <div>
                <dt>Jumlah</dt>
                <dd>{rupiah.format(Number(content.amount))}</dd>
              </div>
            )}
          </dl>
          <p>Buat bayar, scan kode ini dari app bank atau e-wallet kamu.</p>
        </>
      )}
      {(content.kind === 'link' || content.kind === 'text') && <p className="raw quiet">{text}</p>}
      {content.kind === 'contact' && <p className="raw">{content.label}</p>}

      <div className="sheet-actions">
        {copyable && (
          <button className="button" onClick={() => void copy(copyable)}>
            <Copy aria-hidden /> <span aria-live="polite">{copied ?? copyLabel}</span>
          </button>
        )}
        {(content.kind === 'link' || content.kind === 'contact') && (
          <a className="button primary" href={content.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden /> Buka
          </a>
        )}
      </div>
      <form method="dialog">
        <button className="button wide">Scan lagi</button>
      </form>
    </Sheet>
  )
}
