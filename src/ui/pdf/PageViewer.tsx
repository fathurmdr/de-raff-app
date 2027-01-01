import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Point } from '../../imaging/types'
import type { OpenPdf } from '../../pdf/open'
import { BlobImage } from '../common'
import { usePageImage } from './parts'

/** A finger that moves less than this is a tap. */
const SLOP = 8
/** Dragging further than this turns the page. */
const ENOUGH = 50
const MAX_ZOOM = 6
const TAP_ZOOM = 2.5
const DOUBLE_TAP_MS = 300

const PLAIN = { zoom: 1, x: 0, y: 0 }

/** One page at a time. Swipe to turn, pinch or double tap to zoom. */
export function PageViewer({ of }: { of: OpenPdf | Blob }) {
  const count = of instanceof Blob ? 1 : of.pageCount
  const area = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(0)
  const [view, setView] = useState(PLAIN)
  /** How far a finger has dragged the page aside, or nothing when none does. */
  const [aside, setAside] = useState<number>()
  const fingers = useRef(new Map<number, Point>())
  const press = useRef<{ start: Point; moved: boolean; pinched: boolean }>(undefined)
  const lastTap = useRef<{ time: number; at: Point }>(undefined)
  const last = count - 1

  function turn(by: number) {
    const next = Math.min(last, Math.max(0, page + by))
    if (next === page) return
    setPage(next)
    setView(PLAIN)
  }

  /** From the middle of the area. */
  const at = (e: { clientX: number; clientY: number }): Point => {
    const box = area.current!.getBoundingClientRect()
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 }
  }

  /** Keeps the spot under the fingers under the fingers, and the page in view. */
  function move(before: Point, after: Point, factor: number) {
    const { clientWidth, clientHeight } = area.current!
    const image = area.current!.querySelector<HTMLImageElement>('.leaf.current img')
    const fit = image?.naturalWidth
      ? Math.min(image.clientWidth / image.naturalWidth, clientHeight / image.naturalHeight)
      : 0
    setView((v) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom * factor))
      const k = zoom / v.zoom
      const along = (from: number, to: number, shift: number, room: number, size: number) => {
        const limit = Math.max(0, (size * fit * zoom - room) / 2)
        return Math.min(limit, Math.max(-limit, to - (from - shift) * k))
      }
      return {
        zoom,
        x: along(before.x, after.x, v.x, clientWidth, image?.naturalWidth ?? 0),
        y: along(before.y, after.y, v.y, clientHeight, image?.naturalHeight ?? 0),
      }
    })
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button) return
    e.currentTarget.setPointerCapture(e.pointerId)
    fingers.current.set(e.pointerId, at(e))
    if (fingers.current.size === 1) press.current = { start: at(e), moved: false, pinched: false }
    else if (press.current) {
      press.current.pinched = true
      setAside(undefined)
    }
  }

  function onPointerMove(e: PointerEvent) {
    const old = fingers.current.get(e.pointerId)
    const p = press.current
    if (!old || !p) return
    const now = at(e)
    if (!p.moved && !p.pinched) {
      if (Math.hypot(now.x - p.start.x, now.y - p.start.y) < SLOP) return
      p.moved = true
    }
    fingers.current.set(e.pointerId, now)
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1]
    if (other) {
      const gap = (q: Point) => Math.max(20, Math.hypot(q.x - other.x, q.y - other.y))
      const middle = (q: Point) => ({ x: (q.x + other.x) / 2, y: (q.y + other.y) / 2 })
      move(middle(old), middle(now), gap(now) / gap(old))
    } else if (view.zoom > 1) move(old, now, 1)
    else if (!p.pinched) {
      const dx = now.x - p.start.x
      // Nothing comes after the last page, so it gives way only a little.
      setAside((dx > 0 ? page === 0 : page === last) ? dx / 4 : dx)
    }
  }

  function onPointerEnd(e: PointerEvent) {
    if (!fingers.current.delete(e.pointerId) || fingers.current.size) return
    const p = press.current
    press.current = undefined
    setAside(undefined)
    if (!p || e.type !== 'pointerup' || p.pinched) return
    const now = at(e)
    if (p.moved) {
      if (aside !== undefined && Math.abs(now.x - p.start.x) > ENOUGH) turn(now.x < p.start.x ? 1 : -1)
      return
    }
    const before = lastTap.current
    const twice = before && e.timeStamp - before.time < DOUBLE_TAP_MS && Math.hypot(now.x - before.at.x, now.y - before.at.y) < 40
    lastTap.current = twice ? undefined : { time: e.timeStamp, at: now }
    if (twice) move(now, now, view.zoom > 1 ? 0 : TAP_ZOOM)
  }

  // Pinching on a trackpad arrives as a wheel with Ctrl. React's own listener can't stop the browser's zoom.
  const wheel = useRef<(e: WheelEvent) => void>(undefined)
  useEffect(() => {
    wheel.current = (e) => {
      if (!e.ctrlKey && view.zoom === 1) return
      e.preventDefault()
      const p = at(e)
      if (e.ctrlKey) move(p, p, Math.exp(-e.deltaY / 200))
      else move(p, { x: p.x - e.deltaX, y: p.y - e.deltaY }, 1)
    }
  })
  useEffect(() => {
    const el = area.current!
    const listener = (e: WheelEvent) => wheel.current?.(e)
    el.addEventListener('wheel', listener, { passive: false })
    return () => el.removeEventListener('wheel', listener)
  }, [])

  function onKeyDown(e: KeyboardEvent) {
    const middle = { x: 0, y: 0 }
    if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1)
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1)
    else if (e.key === '+' || e.key === '=') move(middle, middle, 1.4)
    else if (e.key === '-') move(middle, middle, 1 / 1.4)
    else return
    e.preventDefault()
  }

  const near = [page - 1, page, page + 1].filter((i) => i >= 0 && i <= last)
  return (
    <>
      <div
        ref={area}
        className="viewer"
        role="group"
        tabIndex={0}
        aria-label={
          last ? `Preview halaman ${page + 1} dari ${count}. Panah kiri dan kanan untuk ganti halaman, plus dan minus untuk zoom.` : 'Preview. Plus dan minus untuk zoom.'
        }
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onKeyDown={onKeyDown}
      >
        <div
          className="leaves"
          style={{ '--page': page, '--aside': `${aside ?? 0}px`, transition: aside === undefined ? undefined : 'none' } as CSSProperties}
        >
          {near.map((i) => (
            <Leaf key={i} index={i} view={i === page ? view : undefined}>
              {of instanceof Blob ? <BlobImage blob={of} alt="" /> : <PdfPage pdf={of} index={i} close={i === page && view.zoom > 1.2} />}
            </Leaf>
          ))}
        </div>
      </div>
      {last > 0 && (
        <div className="pager">
          <button className="icon-button" aria-label="Halaman sebelumnya" disabled={page === 0} onClick={() => turn(-1)}>
            <ChevronLeft />
          </button>
          <span aria-live="polite">
            Halaman {page + 1} dari {count}
          </span>
          <button className="icon-button" aria-label="Halaman berikutnya" disabled={page === last} onClick={() => turn(1)}>
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  )
}

/** `view` is only there for the page in the middle. */
function Leaf({ index, view, children }: { index: number; view?: typeof PLAIN; children: ReactNode }) {
  return (
    <div
      className={view ? 'leaf current' : 'leaf'}
      aria-hidden
      style={
        {
          '--index': index,
          transform: view && view.zoom > 1 ? `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` : undefined,
        } as CSSProperties
      }
    >
      {children}
    </div>
  )
}

/** Drawn again with more detail when it is zoomed in. */
function PdfPage({ pdf, index, close }: { pdf: OpenPdf; index: number; close: boolean }) {
  const plain = usePageImage(pdf, index, 1600)
  const sharp = usePageImage(pdf, index, 3200, close)
  return <BlobImage blob={close && sharp ? sharp : plain} alt="" />
}
