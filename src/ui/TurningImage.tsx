import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BlobImage } from './common'

/** How long a quarter turn takes. */
const TURN_MS = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260

/** A picture and how many quarter turns it already has. Counts on past a full circle. */
export interface Picture {
  blob: Blob
  turn: number
}

/**
 * Turns smoothly when `turn` changes. It starts at once with the picture it has, and changes to
 * the picture drawn for the new position when that one is ready and the movement is over. Both look
 * the same by then, so the change does not show, however long drawing takes.
 */
export function TurningImage({ picture, turn, alt }: { picture?: Picture; turn: number; alt: string }) {
  const [front, setFront] = useState(picture)
  const [loaded, setLoaded] = useState<number>()
  const [still, setStill] = useState(turn)
  const layer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // The movement starts a frame or two later than this does.
    const timer = setTimeout(() => setStill(turn), TURN_MS && TURN_MS + 40)
    return () => clearTimeout(timer)
  }, [turn])

  // A new picture in the same position, for example after moving a slider, takes over right away.
  const next = picture && front && picture.turn !== front.turn ? picture : undefined
  if (picture && picture !== front && (!next || (next.turn === turn && still === turn && loaded === turn))) setFront(picture)

  const turned = front ? turn - front.turn : 0
  /** Returns false when the picture has no size yet. */
  function place(ms: number) {
    const box = layer.current
    if (!box) return true
    const img = box.querySelector('img')
    let fit = 1
    if (img?.naturalWidth && turned % 2) {
      const { naturalWidth: w, naturalHeight: h } = img
      const size = (width: number, height: number) => Math.min(1, box.clientWidth / width, box.clientHeight / height)
      fit = size(h, w) / size(w, h)
    }
    box.style.transition = `transform ${ms}ms ease-out`
    box.style.transform = turned ? `rotate(${turned * 90}deg) scale(${fit})` : ''
    return !!img?.naturalWidth
  }
  const placed = useRef(true)
  const placedTurn = useRef<number>(undefined)
  useLayoutEffect(() => {
    // A picture that just appeared starts in its position, only one already on screen moves there.
    placed.current = place(placedTurn.current === front?.turn ? TURN_MS : 0)
    placedTurn.current = front?.turn
  }, [turned, front?.turn])

  if (!front) return null
  return (
    <>
      <div key={front.turn} ref={layer} className="layer" onLoad={() => !placed.current && (placed.current = place(0))}>
        <BlobImage blob={front.blob} alt={alt} />
      </div>
      {next && next.turn === turn && (
        <div
          key={next.turn}
          className="layer"
          hidden
          onLoad={(e) => {
            const done = () => setLoaded(next.turn)
            void (e.target as HTMLImageElement).decode().then(done, done)
          }}
        >
          <BlobImage blob={next.blob} alt="" />
        </div>
      )}
    </>
  )
}
