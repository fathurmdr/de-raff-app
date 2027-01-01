import { Images } from 'lucide-react'
import { useRef, useState } from 'react'
import { detectFrame } from '../imaging/client'
import type { Quad, Raster } from '../imaging/types'
import { CameraTop, useCamera, useFrames, Viewfinder } from './camera'
import { Busy, FileButton } from './common'

const LIVE_SIZE = 300

/** Camera that outlines the paper it sees. Hands over photos from the shutter or the gallery. */
export function PaperCamera({
  onFiles,
  progress,
  error,
}: {
  onFiles: (files: File[]) => Promise<void>
  /** Shown while the photos are being handled. */
  progress?: string
  error?: string
}) {
  const camera = useCamera({ width: 3840, height: 2160 })
  const { videoRef, size, blocked } = camera
  const [quad, setQuad] = useState<Quad | null>(null)
  const [capturing, setCapturing] = useState(false)
  const misses = useRef(0)
  const busy = capturing || progress !== undefined

  useFrames(camera, {
    active: !busy,
    maxSide: LIVE_SIZE,
    pause: 80,
    onFrame: async ({ width, height, data }) => {
      const found = await detectFrame({ width, height, data } as Raster).catch(() => null)
      // Hold the outline through a single missed frame, so it does not flicker.
      misses.current = found ? 0 : misses.current + 1
      if (found || misses.current > 2) setQuad(found)
    },
  })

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
      if (blob) await onFiles([new File([blob], 'scan.jpg', { type: 'image/jpeg' })])
    } finally {
      setCapturing(false)
      void videoRef.current?.play().catch(() => {})
    }
  }

  const hint = error ?? (blocked ? '' : quad ? 'Dokumen terdeteksi' : 'Arahkan kamera ke dokumen')
  return (
    <div className="screen dark camera">
      <CameraTop camera={camera} />
      <Viewfinder camera={camera} hint={hint} onFiles={(f) => void onFiles(f)}>
        {size && quad && (
          <svg className="outline" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden>
            <polygon points={quad.map((p) => `${p.x * size.width},${p.y * size.height}`).join(' ')} />
          </svg>
        )}
      </Viewfinder>
      <footer className="shutter-bar">
        <FileButton className="icon-button" label="Pilih dari galeri" onFiles={(f) => void onFiles(f)}>
          <Images aria-hidden />
        </FileButton>
        {!blocked && (
          <button className="shutter" aria-label="Ambil foto" disabled={!size || busy} onClick={() => void shoot()} />
        )}
      </footer>
      {busy && <Busy>{progress ?? 'Memproses foto'}</Busy>}
    </div>
  )
}
