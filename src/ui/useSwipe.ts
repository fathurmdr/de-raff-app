import { useRef, useState, type CSSProperties, type PointerEvent } from 'react'

const MIN_DISTANCE = 60
/** A quick flick counts too, even when it is short. Pixels per ms. */
const FLICK = 0.4

/** Horizontal swipe with the content following the finger. Leave a side out when there is no page. */
export function useSwipe({ onNext, onPrevious }: { onNext?: () => void; onPrevious?: () => void }) {
  const start = useRef<{ id: number; x: number; y: number; time: number }>(undefined)
  const [offset, setOffset] = useState(0)

  const stop = () => {
    start.current = undefined
    setOffset(0)
  }

  const handlers = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      // A second finger means zooming, and a button has its own use for the touch.
      if (!e.isPrimary || (e.target as Element).closest('button')) return stop()
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove(e: PointerEvent) {
      const from = start.current
      if (!from || e.pointerId !== from.id) return
      const dx = e.clientX - from.x
      const blocked = dx < 0 ? !onNext : !onPrevious
      // On the first and last page it gives a little, to show that there is nothing more.
      setOffset(blocked ? dx / 5 : dx)
    },
    onPointerUp(e: PointerEvent) {
      const from = start.current
      if (!from || e.pointerId !== from.id) return
      const dx = e.clientX - from.x
      const dy = e.clientY - from.y
      const speed = Math.abs(dx) / Math.max(1, e.timeStamp - from.time)
      stop()
      if (Math.abs(dx) < Math.abs(dy) * 1.5) return
      if (Math.abs(dx) < MIN_DISTANCE && !(speed > FLICK && Math.abs(dx) > 20)) return
      if (dx < 0) onNext?.()
      else onPrevious?.()
    },
    onPointerCancel: stop,
  }
  const style: CSSProperties = offset
    ? { transform: `translateX(${offset}px)` }
    : { transition: 'transform 0.18s ease-out' }
  return { handlers, style }
}
