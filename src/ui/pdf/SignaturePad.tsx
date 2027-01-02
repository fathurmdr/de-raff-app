import { Eraser, ImageUp, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { fromPhoto, trim, type Signature } from '../../pdf/signature'
import { FileButton } from '../common'

const INKS = { Hitam: '#15161a', Biru: '#1b3fa8' } as const
type Ink = keyof typeof INKS

interface Dot {
  x: number
  y: number
}

/** Full screen, so there is room to sign with a finger. */
export function SignaturePad({
  onDone,
  onClose,
}: {
  onDone: (signature: Signature, keep: boolean) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<Dot[][]>([])
  const [ink, setInk] = useState<Ink>('Hitam')
  const [empty, setEmpty] = useState(true)
  const [keep, setKeep] = useState(false)
  const [error, setError] = useState<string>()

  function paint(color: string) {
    const el = canvas.current
    if (!el) return
    const scale = el.width / el.clientWidth
    const ctx = el.getContext('2d')!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, el.clientWidth, el.clientHeight)
    ctx.strokeStyle = ctx.fillStyle = color
    ctx.lineWidth = 3.2
    ctx.lineCap = ctx.lineJoin = 'round'
    for (const dots of strokes.current) {
      ctx.beginPath()
      if (dots.length < 3) {
        ctx.arc(dots[0].x, dots[0].y, 2, 0, 7)
        ctx.fill()
        continue
      }
      // Curves through the midpoints smooth out the finger's corners.
      ctx.moveTo(dots[0].x, dots[0].y)
      for (let i = 1; i < dots.length - 1; i++) {
        ctx.quadraticCurveTo(dots[i].x, dots[i].y, (dots[i].x + dots[i + 1].x) / 2, (dots[i].y + dots[i + 1].y) / 2)
      }
      ctx.lineTo(dots[dots.length - 1].x, dots[dots.length - 1].y)
      ctx.stroke()
    }
  }
  const repaint = useRef(() => {})
  useEffect(() => {
    repaint.current = () => paint(INKS[ink])
    repaint.current()
  }, [ink])

  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
    const el = canvas.current!
    const fit = new ResizeObserver(() => {
      const scale = Math.max(2, Math.min(3, devicePixelRatio))
      el.width = el.clientWidth * scale
      el.height = el.clientHeight * scale
      repaint.current()
    })
    fit.observe(el)
    return () => fit.disconnect()
  }, [])

  const dot = (e: { clientX: number; clientY: number }): Dot => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }

  async function usePhoto(file: File | undefined) {
    if (!file) return
    setError(undefined)
    try {
      const signature = await fromPhoto(file)
      if (signature) return onDone(signature, keep)
      setError('Tanda tangan tidak terlihat di foto ini. Coba foto yang lebih dekat dan terang.')
    } catch (e) {
      console.error(e)
      setError('Foto tidak bisa dibuka. Coba JPG atau PNG.')
    }
  }

  return (
    <dialog ref={dialog} className="sign-pad" aria-label="Buat tanda tangan" onClose={onClose}>
      <div className="screen">
        <header className="top">
          <button className="icon-button" aria-label="Tutup" onClick={() => dialog.current!.close()}>
            <X />
          </button>
          <h2 className="tool-title">Tanda tangan di sini</h2>
          <button
            className="icon-button"
            aria-label="Hapus coretan"
            disabled={empty}
            onClick={() => {
              strokes.current = []
              setEmpty(true)
              repaint.current()
            }}
          >
            <Eraser />
          </button>
        </header>
        {error && (
          <p role="alert" className="notice">
            {error}
          </p>
        )}
        <div className="pad-area">
          <canvas
            ref={canvas}
            onPointerDown={(e) => {
              if (!e.isPrimary) return
              e.currentTarget.setPointerCapture(e.pointerId)
              strokes.current.push([dot(e)])
              setEmpty(false)
              repaint.current()
            }}
            onPointerMove={(e) => {
              if (!e.isPrimary || !e.currentTarget.hasPointerCapture(e.pointerId)) return
              const moves = e.nativeEvent.getCoalescedEvents?.() ?? []
              strokes.current.at(-1)!.push(...(moves.length ? moves : [e.nativeEvent]).map(dot))
              repaint.current()
            }}
          />
        </div>
        <div className="ink" role="radiogroup" aria-label="Warna tinta">
          {(Object.keys(INKS) as Ink[]).map((name) => (
            <button
              key={name}
              role="radio"
              aria-checked={ink === name}
              aria-label={name}
              style={{ background: INKS[name] }}
              onClick={() => setInk(name)}
            />
          ))}
        </div>
        <div className="keep">
          <label className="check">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            Simpan di perangkat ini
          </label>
          {keep && <p className="quiet">Siapa pun yang membuka De Raff di perangkat ini bisa memakainya.</p>}
        </div>
        <footer className="bar">
          <FileButton className="button" onFiles={([file]) => void usePhoto(file)}>
            <ImageUp aria-hidden /> Dari foto
          </FileButton>
          <button
            className="button primary grow"
            disabled={empty}
            onClick={() => {
              const signature = trim(canvas.current!)
              if (signature) onDone(signature, keep)
            }}
          >
            Pakai
          </button>
        </footer>
      </div>
    </dialog>
  )
}
