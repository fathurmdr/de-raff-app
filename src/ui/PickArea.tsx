import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { Point, Quad } from '../imaging/types'

/** How far from a word a finger may land, in screen pixels. Small print is hard to hit. */
const REACH = 24
/** A finger that moves less than this is a tap. */
const SLOP = 8
const MAX_ZOOM = 6
/** Room for the menu, and for the close button above it. */
const MENU = { half: 116, height: 48, gap: 12, top: 64 }
/** How far the handles hang below the text. */
const HANDLE = 30

const points = (quad: Quad) => quad.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' ')

export function Marks({ quads, className }: { quads: Quad[]; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
      {quads.map((quad, i) => (
        <polygon key={i} points={points(quad)} />
      ))}
    </svg>
  )
}

export interface PickWord {
  /** Words of the same line are drawn as one block. */
  line: number
  quad: Quad
}

/** First and last picked word, in reading order. */
export interface Range {
  from: number
  to: number
}

type Gesture =
  /** Not clear yet whether this is a tap or a slide. */
  | { kind: 'press'; start: Point; word?: number }
  /** One end follows the finger. `shift` goes from the finger to the text it holds on to. */
  | { kind: 'pick'; fixed: number; shift: Point; before?: Range }
  | { kind: 'move' }

/**
 * A picture with text on it, picked the way text on a phone is. Tap a word, then drag the
 * handles, or slide over the text right away. Two fingers zoom. `menu` floats at the picked text.
 */
export function PickArea({
  canvas,
  words,
  lines,
  waiting,
  range,
  onRange,
  menu,
}: {
  canvas: HTMLCanvasElement
  /** In reading order. Quads are fractions of the picture. */
  words: PickWord[]
  lines: Quad[]
  /** Lines that are found but not read yet. */
  waiting: Quad[]
  range?: Range
  onRange?: (range?: Range) => void
  menu: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ width: 0, height: 0 })
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 })
  const fingers = useRef(new Map<number, Point>())
  const gesture = useRef<Gesture | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    ref.current!.prepend(canvas)
    return () => canvas.remove()
  }, [canvas])

  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => setArea({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // The whole picture fits at zoom 1, in the middle.
  const fit = Math.min(area.width / canvas.width, area.height / canvas.height)
  const width = canvas.width * fit * view.zoom
  const height = canvas.height * fit * view.zoom
  const left = (area.width - width) / 2 + view.x
  const top = (area.height - height) / 2 + view.y
  const toScreen = (p: Point): Point => ({ x: left + p.x * width, y: top + p.y * height })

  useLayoutEffect(() => {
    canvas.style.transform = `translate(${left}px, ${top}px) scale(${width / canvas.width})`
  }, [canvas, left, top, width])

  const at = (e: PointerEvent): Point => {
    const box = ref.current!.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }

  function wordAt(p: Point, reach: number): number | undefined {
    let nearest: number | undefined
    let best = reach
    words.forEach(({ quad }, i) => {
      const d = distanceTo(quad.map(toScreen) as Quad, p)
      if (d < best) {
        best = d
        nearest = i
      }
    })
    return nearest
  }

  function onPointerDown(e: PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = at(e)
    fingers.current.set(e.pointerId, p)
    const g = gesture.current
    if (fingers.current.size > 1) {
      // The first finger of a pinch may have picked something. Undo that.
      if (g?.kind === 'pick') onRange?.(g.before)
      gesture.current = { kind: 'move' }
      setBusy(true)
      return
    }
    const end = (e.target as HTMLElement).dataset.end
    if (end && range) {
      const word = words[end === 'from' ? range.from : range.to].quad.map(toScreen)
      const held = end === 'from' ? middle(word[0], word[3]) : middle(word[1], word[2])
      gesture.current = {
        kind: 'pick',
        fixed: end === 'from' ? range.to : range.from,
        shift: { x: held.x - p.x, y: held.y - p.y },
        before: range,
      }
      setBusy(true)
    } else {
      gesture.current = { kind: 'press', start: p, word: wordAt(p, REACH) }
    }
  }

  function onPointerMove(e: PointerEvent) {
    const old = fingers.current.get(e.pointerId)
    if (!old) return
    const now = at(e)
    if (gesture.current?.kind === 'press') {
      const { start, word } = gesture.current
      if (Math.hypot(now.x - start.x, now.y - start.y) < SLOP) return
      gesture.current =
        word === undefined || !onRange
          ? { kind: 'move' }
          : { kind: 'pick', fixed: word, shift: { x: 0, y: 0 }, before: range }
      setBusy(true)
    }
    fingers.current.set(e.pointerId, now)
    const g = gesture.current
    if (g?.kind === 'pick') {
      const word = wordAt({ x: now.x + g.shift.x, y: now.y + g.shift.y }, Infinity)
      if (word !== undefined) onRange?.({ from: Math.min(g.fixed, word), to: Math.max(g.fixed, word) })
    } else if (g?.kind === 'move') {
      const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1]
      if (other) {
        const gap = (p: Point) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y))
        move(middle(old, other), middle(now, other), gap(now) / gap(old))
      } else move(old, now, 1)
    }
  }

  /** Keeps the spot under the fingers under the fingers. */
  function move(before: Point, after: Point, factor: number) {
    setView((v) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom * factor))
      const k = zoom / v.zoom
      const along = (from: number, to: number, shift: number, room: number, size: number) => {
        const limit = Math.max(0, (size * zoom - room) / 2)
        return Math.min(limit, Math.max(-limit, to - room / 2 - (from - room / 2 - shift) * k))
      }
      return {
        zoom,
        x: along(before.x, after.x, v.x, area.width, canvas.width * fit),
        y: along(before.y, after.y, v.y, area.height, canvas.height * fit),
      }
    })
  }

  function onPointerEnd(e: PointerEvent) {
    if (!fingers.current.delete(e.pointerId)) return
    const g = gesture.current
    if (g?.kind === 'press' && e.type === 'pointerup') {
      onRange?.(g.word === undefined ? undefined : { from: g.word, to: g.word })
    }
    if (fingers.current.size) return
    gesture.current = null
    setBusy(false)
  }

  const picked = range ? words.slice(range.from, range.to + 1) : []
  const blocks: Quad[] = []
  picked.forEach(({ line, quad }, i) => {
    const last = blocks.length - 1
    if (i && picked[i - 1].line === line) blocks[last] = [blocks[last][0], quad[1], quad[2], blocks[last][3]]
    else blocks.push(quad)
  })

  const place = { left, top, width, height }
  return (
    <div
      ref={ref}
      className="pick-area"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <div className="pick-marks" style={place}>
        <Marks quads={waiting} className="waiting" />
        <Marks quads={lines} />
        <Marks quads={blocks} className="picked" />
      </div>
      {picked.length > 0 && (
        <>
          <Handle end="from" at={toScreen(picked[0].quad[3])} />
          <Handle end="to" at={toScreen(picked[picked.length - 1].quad[2])} />
          {!busy && (
            // Taps on the menu are not taps on the picture.
            <div className="pick-menu" style={menuPlace()} onPointerDown={(e) => e.stopPropagation()}>
              {menu}
            </div>
          )}
        </>
      )}
    </div>
  )

  /** Above the picked text, or below it, or over it when it fills the picture. */
  function menuPlace() {
    const corners = blocks.flatMap((quad) => quad.map(toScreen))
    const xs = corners.map((p) => p.x)
    const ys = corners.map((p) => p.y)
    const center = (Math.max(0, Math.min(...xs)) + Math.min(area.width, Math.max(...xs))) / 2
    const above = Math.min(...ys) - MENU.gap - MENU.height
    const below = Math.max(...ys) + HANDLE + MENU.gap
    const lowest = area.height - MENU.height - MENU.gap
    const fits = (y: number) => y >= MENU.top && y <= lowest
    return {
      left: Math.min(area.width - MENU.half - 8, Math.max(MENU.half + 8, center)),
      top: fits(above) ? above : fits(below) ? below : MENU.top,
    }
  }
}

function Handle({ end, at }: { end: 'from' | 'to'; at: Point }) {
  return <div className="pick-handle" data-end={end} style={{ left: at.x, top: at.y }} />
}

const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** How far a point is from a word, 0 when it is inside. */
function distanceTo([tl, tr, , bl]: Quad, p: Point): number {
  const side = (to: Point) => {
    const dx = to.x - tl.x
    const dy = to.y - tl.y
    const length = Math.hypot(dx, dy) || 1
    const along = ((p.x - tl.x) * dx + (p.y - tl.y) * dy) / length
    return Math.max(0, -along, along - length)
  }
  return Math.hypot(side(tr), side(bl))
}
