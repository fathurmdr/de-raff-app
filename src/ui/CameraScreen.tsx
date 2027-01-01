import { Camera, Images, X, Zap, ZapOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { detectFrame } from '../imaging/client'
import type { Quad, Raster } from '../imaging/types'
import { back } from '../lib/router'
import { Busy, FileButton, useImport } from './common'

const LIVE_SIZE = 300

export function CameraScreen({ docId }: { docId?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [track, setTrack] = useState<MediaStreamTrack>()
  const [size, setSize] = useState<{ width: number; height: number }>()
  const [quad, setQuad] = useState<Quad | null>(null)
  const [blocked, setBlocked] = useState<string>()
  const [torch, setTorch] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const { progress, error, importFiles } = useImport(docId)
  const busy = capturing || progress !== undefined

  useEffect(() => {
    let stream: MediaStream | undefined
    let stopped = false
    const open = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setBlocked('Browser ini nggak bisa buka kamera dari dalam app.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        })
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        videoRef.current!.srcObject = stream
        setTrack(stream.getVideoTracks()[0])
      } catch (e) {
        if (stopped) return
        const name = e instanceof DOMException ? e.name : ''
        setBlocked(
          name === 'NotAllowedError'
            ? 'Izin kamera belum dikasih. Nyalain di setelan browser, atau pakai cara di bawah.'
            : name === 'NotFoundError'
              ? 'Kamera nggak ketemu di perangkat ini.'
              : 'Kamera nggak bisa dibuka. Mungkin lagi dipakai app lain.',
        )
      }
    }
    void open()
    return () => {
      stopped = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  // Live outline. The next frame is only taken once the last one is done, so slow phones keep up.
  useEffect(() => {
    if (!size || busy) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const scale = LIVE_SIZE / Math.max(size.width, size.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(size.width * scale)
    canvas.height = Math.round(size.height * scale)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    let misses = 0
    const tick = async () => {
      const video = videoRef.current
      if (stopped || !video) return
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const { width, height, data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const found = await detectFrame({ width, height, data } as Raster).catch(() => null)
      if (stopped) return
      // Hold the outline through a single missed frame, so it does not flicker.
      misses = found ? 0 : misses + 1
      if (found || misses > 2) setQuad(found)
      timer = setTimeout(() => void tick(), 80)
    }
    void tick()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [size, busy])

  async function shoot() {
    const video = videoRef.current
    if (!video || !size || busy) return
    setCapturing(true)
    video.pause()
    try {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d')!.drawImage(video, 0, 0)
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.95))
      if (blob) await importFiles([new File([blob], 'scan.jpg', { type: 'image/jpeg' })], { replace: true })
    } finally {
      setCapturing(false)
      void videoRef.current?.play().catch(() => {})
    }
  }

  const canTorch = Boolean((track?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch)
  async function toggleTorch() {
    const next = !torch
    try {
      await track?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      setTorch(next)
    } catch (e) {
      console.error(e)
    }
  }

  return (
    <div className="screen dark camera">
      <header className="top">
        <button className="icon-button" aria-label="Tutup kamera" onClick={() => back({ screen: 'home' })}>
          <X />
        </button>
        {canTorch && (
          <button
            className="icon-button"
            aria-label="Lampu kilat"
            aria-pressed={torch}
            onClick={() => void toggleTorch()}
          >
            {torch ? <Zap /> : <ZapOff />}
          </button>
        )}
      </header>

      <main className="viewfinder">
        {blocked ? (
          <div className="empty">
            <h2>Kamera belum bisa dipakai</h2>
            <p>{blocked}</p>
            <FileButton
              className="button primary"
              capture
              onFiles={(f) => void importFiles(f, { replace: true })}
            >
              <Camera aria-hidden /> Buka app kamera HP
            </FileButton>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onResize={(e) => setSize({ width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight })}
              onLoadedMetadata={(e) =>
                setSize({ width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight })
              }
            />
            {size && quad && (
              <svg className="outline" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden>
                <polygon points={quad.map((p) => `${p.x * size.width},${p.y * size.height}`).join(' ')} />
              </svg>
            )}
            <p className="hint" role="status">
              {error ?? (quad ? 'Kertas ketemu, jepret aja' : 'Arahin ke kertas')}
            </p>
          </>
        )}
      </main>

      <footer className="shutter-bar">
        <FileButton
          className="icon-button"
          label="Pilih dari galeri"
          onFiles={(f) => void importFiles(f, { replace: true })}
        >
          <Images aria-hidden />
        </FileButton>
        {!blocked && (
          <button className="shutter" aria-label="Jepret" disabled={!size || busy} onClick={() => void shoot()} />
        )}
      </footer>
      {busy && <Busy>{progress ?? 'Memproses foto'}</Busy>}
    </div>
  )
}
