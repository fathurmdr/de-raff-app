import { Camera, X, Zap, ZapOff } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { back } from '../lib/router'
import { FileButton } from './common'

/**
 * The back camera, open for as long as the screen is shown. While `paused` the torch is off.
 * It comes back on afterwards if it was on before.
 */
export function useCamera(ideal: { width: number; height: number }, paused = false) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [track, setTrack] = useState<MediaStreamTrack>()
  const [size, setSize] = useState<{ width: number; height: number }>()
  const [blocked, setBlocked] = useState<string>()
  const [torch, setTorch] = useState(false)
  const { width, height } = ideal

  useEffect(() => {
    let stream: MediaStream | undefined
    let stopped = false
    const open = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setBlocked('Browser ini tidak bisa membuka kamera.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: width }, height: { ideal: height } },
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
            ? 'Izin kamera belum diberikan. Aktifkan di pengaturan browser, atau pakai pilihan di bawah.'
            : name === 'NotFoundError'
              ? 'Kamera tidak ditemukan di perangkat ini.'
              : 'Kamera tidak bisa dibuka. Mungkin sedang dipakai aplikasi lain.',
        )
      }
    }
    void open()
    return () => {
      stopped = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [width, height])

  const canTorch = Boolean((track?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch)
  const lit = torch && !paused
  const wasLit = useRef(false)
  useEffect(() => {
    if (!track || lit === wasLit.current) return
    wasLit.current = lit
    track.applyConstraints({ advanced: [{ torch: lit } as MediaTrackConstraintSet] }).catch((e) => {
      console.error(e)
      wasLit.current = false
      setTorch(false)
    })
  }, [track, lit])
  const toggleTorch = () => setTorch(!torch)

  return { videoRef, size, setSize, blocked, torch, canTorch: canTorch && !paused, toggleTorch }
}

type CameraState = ReturnType<typeof useCamera>

/**
 * Reads one small frame after another while `active`. The next frame is only taken once
 * `onFrame` is done with the last one, so slow phones keep up.
 */
export function useFrames(
  { videoRef, size }: CameraState,
  options: { active: boolean; maxSide: number; pause: number; onFrame: (frame: ImageData) => Promise<void> },
) {
  const { active, maxSide, pause } = options
  const onFrame = useRef(options.onFrame)
  onFrame.current = options.onFrame

  useEffect(() => {
    if (!size || !active) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const scale = Math.min(1, maxSide / Math.max(size.width, size.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(size.width * scale)
    canvas.height = Math.round(size.height * scale)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const tick = async () => {
      const video = videoRef.current
      if (stopped || !video) return
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      await onFrame.current(ctx.getImageData(0, 0, canvas.width, canvas.height))
      if (!stopped) timer = setTimeout(() => void tick(), pause)
    }
    void tick()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [videoRef, size, active, maxSide, pause])
}

export function CameraTop({ camera }: { camera: CameraState }) {
  return (
    <header className="top">
      <button className="icon-button" aria-label="Tutup kamera" onClick={() => back({ screen: 'home' })}>
        <X />
      </button>
      {camera.canTorch && (
        <button
          className="icon-button"
          aria-label="Lampu kilat"
          aria-pressed={camera.torch}
          onClick={camera.toggleTorch}
        >
          {camera.torch ? <Zap /> : <ZapOff />}
        </button>
      )}
    </header>
  )
}

/** The live picture, or a way around it through the phone's own camera app. */
export function Viewfinder({
  camera,
  hint,
  onFiles,
  children,
}: {
  camera: CameraState
  hint: string
  onFiles: (files: File[]) => void
  children?: ReactNode
}) {
  const { videoRef, blocked, setSize } = camera
  const measure = (video: HTMLVideoElement) => setSize({ width: video.videoWidth, height: video.videoHeight })
  return (
    <main className="viewfinder">
      {blocked ? (
        <div className="empty">
          <h2>Kamera tidak bisa dipakai</h2>
          <p>{blocked}</p>
          <FileButton className="button primary" capture onFiles={onFiles}>
            <Camera aria-hidden /> Buka aplikasi kamera
          </FileButton>
          <p role="status">{hint}</p>
        </div>
      ) : (
        <>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onResize={(e) => measure(e.currentTarget)}
            onLoadedMetadata={(e) => measure(e.currentTarget)}
          />
          {children}
          <p className="hint" role="status">
            {hint}
          </p>
        </>
      )}
    </main>
  )
}
