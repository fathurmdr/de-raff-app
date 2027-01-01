import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import type { Point, Quad } from '../imaging/types'

/** How far from a word a finger may land, in screen pixels. Small print is hard to hit. */
const REACH = 24
const MAX_ZOOM = 6

const points = (quad: Quad) => quad.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' ')

export function Marks({ quads, className }: { quads: Quad[]; className?: string }) {
  return (
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
      {quads.map((quad, i) => (
        <polygon key={i} className={className} points={points(quad)} />
      ))}
    </svg>
  )
}

interface Piece {
  order: number
  quad: Quad
}

/**
 * A picture with words on it. Tap a word to pick it or let it go. Slide to pick everything
 * from the first word to the last in reading order. Two fingers zoom and move.
 */
export function PickArea({
  canvas,
  pieces,
  waiting,
  picked,
  onPick,
}: {
  canvas: HTMLCanvasElement
  /** In reading order. Quads are fractions of the picture. */
  pieces: Piece[]
  /** Lines that are found but not read yet. */
  waiting: Quad[]
  picked: ReadonlySet<number>
  onPick?: (picked: ReadonlySet<number>) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
  const fingers = useRef(new Map<number, Point>())
  const slide = useRef<{ from: number; on: boolean; before: ReadonlySet<number> } | null>(null)

  useEffect(() => {
    ref.current?.prepend(canvas)
    return () => canvas.remove()
  }, [canvas])

  function wordAt(e: PointerEvent, reach: number): number | undefined {
    const box = ref.current!.getBoundingClientRect()
    let nearest: number | undefined
    let best = reach
    for (const { order, quad } of pieces) {
      const d = distanceTo(quad, e.clientX - box.left, e.clientY - box.top, box.width, box.height)
      if (d < best) {
        best = d
        nearest = order
      }
    }
    return nearest
  }

  function onPointerDown(e: PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId)
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.current.size > 1) {
      // The first finger of a pinch may have picked a word. Undo that.
      if (slide.current) onPick?.(slide.current.before)
      slide.current = null
      return
    }
    const from = wordAt(e, REACH)
    if (from === undefined || !onPick) return
    slide.current = { from, on: !picked.has(from), before: picked }
    extend(from)
  }

  function extend(to: number) {
    const { from, on, before } = slide.current!
    const next = new Set(before)
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
      if (on) next.add(i)
      else next.delete(i)
    }
    onPick?.(next)
  }

  function onPointerMove(e: PointerEvent) {
    const old = fingers.current.get(e.pointerId)
    if (!old) return
    const now = { x: e.clientX, y: e.clientY }
    fingers.current.set(e.pointerId, now)
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1]
    if (!other) {
      const to = slide.current ? wordAt(e, 3 * REACH) : undefined
      if (to !== undefined) extend(to)
      return
    }
    const gap = (p: Point) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y))
    // Where the picture sits before zooming. It never leaves a gap there.
    const picture = ref.current!
    const area = picture.parentElement!.getBoundingClientRect()
    const width = picture.offsetWidth
    const height = picture.offsetHeight
    const center = { x: area.left + picture.offsetLeft + width / 2, y: area.top + picture.offsetTop + height / 2 }
    setView((v) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(1, (v.zoom * gap(now)) / gap(old)))
      const k = zoom / v.zoom
      // Keeps what is between the fingers between the fingers.
      const move = (before: number, after: number, c: number, shift: number, size: number) => {
        const next = after - c - (before - c - shift) * k
        const limit = ((zoom - 1) * size) / 2
        return Math.min(limit, Math.max(-limit, next))
      }
      return {
        zoom,
        x: move((old.x + other.x) / 2, (now.x + other.x) / 2, center.x, v.x, width),
        y: move((old.y + other.y) / 2, (now.y + other.y) / 2, center.y, v.y, height),
      }
    })
  }

  function onPointerEnd(e: PointerEvent) {
    fingers.current.delete(e.pointerId)
    slide.current = null
  }

  const style = {
    aspectRatio: `${canvas.width} / ${canvas.height}`,
    '--ratio': canvas.width / canvas.height,
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
  } as CSSProperties

  return (
    <div
      className="pick-area"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <div ref={ref} className="pick-picture" style={style}>
        <Marks quads={waiting} className="waiting" />
        <Marks quads={pieces.filter((p) => !picked.has(p.order)).map((p) => p.quad)} className={picked.size ? 'off' : 'word'} />
        <Marks quads={pieces.filter((p) => picked.has(p.order)).map((p) => p.quad)} className="picked" />
      </div>
    </div>
  )
}

/** How far a point is from a word on the screen, 0 when it is inside. */
function distanceTo([tl, tr, , bl]: Quad, x: number, y: number, width: number, height: number): number {
  const side = (to: Point) => {
    const dx = (to.x - tl.x) * width
    const dy = (to.y - tl.y) * height
    const length = Math.hypot(dx, dy) || 1
    const along = ((x - tl.x * width) * dx + (y - tl.y * height) * dy) / length
    return Math.max(0, -along, along - length)
  }
  return Math.hypot(side(tr), side(bl))
}
