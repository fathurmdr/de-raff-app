import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import type { Point } from '../../imaging/types'
import type { OpenPdf } from '../../pdf/open'
import { BlobImage } from '../common'
import { usePageImage } from './parts'

const SIDE = 16
const GAP = 12
/** On a large screen a page doesn't get wider than this. */
const WIDEST = 820
const MAX_ZOOM = 6
const TAP_ZOOM = 2.5
/** A finger that moves less than this is a tap. */
const SLOP = 8
const DOUBLE_TAP_MS = 300
const NUMBER_MS = 1200

const reduced = matchMedia('(prefers-reduced-motion: reduce)')

/** All pages below each other. Scrolling is the browser's own. Pinch or double tap to zoom. */
export function ScrollViewer({ pdf, ratios }: { pdf: OpenPdf; /** Height over width of every page. */ ratios: number[] }) {
  const area = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [zoom, setZoom] = useState(1)
  /** What part is on the screen, in the coordinates of the sheet. */
  const [seen, setSeen] = useState({ top: 0, height: 0 })
  const [scrolling, setScrolling] = useState(true)

  // Everything grows with the zoom, the gaps too, so a pinch is a plain enlargement.
  const pageWidth = Math.min(width - 2 * SIDE, WIDEST)
  const { tops, height } = useMemo(() => {
    const tops: number[] = []
    let y = 4
    for (const ratio of ratios) {
      tops.push(y)
      y += pageWidth * ratio + GAP
    }
    return { tops, height: y }
  }, [ratios, pageWidth])

  const look = useCallback(() => {
    const { scrollTop, clientHeight } = area.current!
    setSeen({ top: scrollTop, height: clientHeight })
  }, [])

  useLayoutEffect(() => {
    const el = area.current!
    const measure = () => {
      setWidth(el.clientWidth)
      look()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [look])

  // Turning the phone keeps the same page in view.
  const before = useRef(height)
  useLayoutEffect(() => {
    if (before.current > 0 && before.current !== height) area.current!.scrollTop *= height / before.current
    before.current = height
  }, [height])

  const timer = useRef(0)
  const showNumber = useCallback(() => {
    setScrolling(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setScrolling(false), NUMBER_MS)
  }, [])
  useEffect(() => {
    showNumber()
    return () => clearTimeout(timer.current)
  }, [showNumber])

  /* ---------- Zoom ---------- */

  const at = (e: { clientX: number; clientY: number }): Point => {
    const box = area.current!.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }

  /** Moves the spot that is at `from` to `to`, `factor` times as large. Only looks that way until `settle`. */
  const transform = (from: Point, to: Point, factor: number) => {
    const { scrollLeft, scrollTop } = area.current!
    const x = to.x + scrollLeft - (from.x + scrollLeft) * factor
    const y = to.y + scrollTop - (from.y + scrollTop) * factor
    return `translate(${x}px, ${y}px) scale(${factor})`
  }

  const settle = (from: Point, to: Point, factor: number) => {
    const el = area.current!
    const left = (from.x + el.scrollLeft) * factor - to.x
    const top = (from.y + el.scrollTop) * factor - to.y
    flushSync(() => setZoom(zoom * factor))
    sheet.current!.style.transform = ''
    el.scrollTo(left, top)
    look()
  }

  const limited = (factor: number) => Math.min(MAX_ZOOM, Math.max(1, zoom * factor)) / zoom

  function zoomTo(p: Point, wanted: number) {
    const factor = limited(wanted)
    if (factor === 1) return
    if (reduced.matches) return settle(p, p, factor)
    const moving = sheet.current!.animate([{ transform: 'none' }, { transform: transform(p, p, factor) }], {
      duration: 180,
      easing: 'ease-out',
    })
    moving.onfinish = () => settle(p, p, factor)
  }

  // Two fingers. These listeners have to stop the browser from scrolling, which React's can't.
  const handlers = useRef<{ start(e: TouchEvent): void; move(e: TouchEvent): void; end(e: TouchEvent): void; wheel(e: WheelEvent): void }>(undefined)
  const pinch = useRef<{ middle: Point; gap: number; to: Point; factor: number }>(undefined)
  useEffect(() => {
    const spread = ([a, b]: TouchList | Touch[]) => ({
      middle: at({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }),
      gap: Math.max(20, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
    })
    handlers.current = {
      start(e) {
        if (e.touches.length !== 2) return
        e.preventDefault()
        lastTap.current = undefined
        const now = spread(e.touches)
        pinch.current = { ...now, to: now.middle, factor: 1 }
      },
      move(e) {
        const p = pinch.current
        if (!p || e.touches.length < 2) return
        e.preventDefault()
        const now = spread(e.touches)
        p.to = now.middle
        p.factor = limited(now.gap / p.gap)
        sheet.current!.style.transform = transform(p.middle, p.to, p.factor)
      },
      end(e) {
        const p = pinch.current
        if (!p || e.touches.length > 1) return
        pinch.current = undefined
        settle(p.middle, p.to, p.factor)
      },
      // Pinching on a trackpad arrives as a wheel with Ctrl.
      wheel(e) {
        if (!e.ctrlKey) return
        e.preventDefault()
        settle(at(e), at(e), limited(Math.exp(-e.deltaY / 200)))
      },
    }
  })
  useEffect(() => {
    const el = area.current!
    const stop = new AbortController()
    const options = { passive: false, signal: stop.signal }
    el.addEventListener('touchstart', (e) => handlers.current!.start(e), options)
    el.addEventListener('touchmove', (e) => handlers.current!.move(e), options)
    el.addEventListener('touchend', (e) => handlers.current!.end(e), options)
    el.addEventListener('touchcancel', (e) => handlers.current!.end(e), options)
    el.addEventListener('wheel', (e) => handlers.current!.wheel(e), options)
    return () => stop.abort()
  }, [])

  // A scroll cancels the pointer, so only taps get to the end.
  const press = useRef<Point>(undefined)
  const lastTap = useRef<{ time: number; at: Point }>(undefined)
  const near = (a: Point, b: Point, reach: number) => Math.hypot(a.x - b.x, a.y - b.y) < reach
  function onPointerUp(e: PointerEvent) {
    const now = at(e)
    if (!press.current || pinch.current || !near(now, press.current, SLOP)) return
    press.current = undefined
    const first = lastTap.current
    const twice = first && e.timeStamp - first.time < DOUBLE_TAP_MS && near(now, first.at, 40)
    lastTap.current = twice ? undefined : { time: e.timeStamp, at: now }
    if (twice) zoomTo(now, zoom > 1 ? 1 / zoom : TAP_ZOOM)
  }

  function onKeyDown(e: KeyboardEvent) {
    const middle = { x: width / 2, y: seen.height / 2 }
    if (e.key === '+' || e.key === '=') zoomTo(middle, 1.4)
    else if (e.key === '-') zoomTo(middle, 1 / 1.4)
    else return
    e.preventDefault()
  }

  /* ---------- Pages ---------- */

  // The last page that starts above `y`.
  const pageAt = (y: number) => {
    let low = 0
    let high = tops.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (tops[middle] * zoom <= y) low = middle
      else high = middle - 1
    }
    return low
  }
  const first = pageAt(seen.top)
  const last = pageAt(seen.top + seen.height)
  // At the very end, a short last page may never reach the middle.
  const atEnd = seen.top > 0 && seen.top + seen.height >= height * zoom - 1
  const current = atEnd ? ratios.length - 1 : pageAt(seen.top + seen.height / 2)

  return (
    <div className="viewer">
      <div
        ref={area}
        className="scroller"
        role="group"
        tabIndex={0}
        aria-label={`Preview, ${ratios.length} halaman. Plus dan minus untuk zoom.`}
        onScroll={() => {
          look()
          showNumber()
        }}
        onPointerDown={(e) => (press.current = e.isPrimary && !e.button ? at(e) : undefined)}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (press.current = undefined)}
        onKeyDown={onKeyDown}
      >
        <div ref={sheet} className="pages-sheet" style={{ width: width * zoom, height: height * zoom }}>
          {width > 0 &&
            ratios.map((ratio, i) =>
              // One page more on both sides, so it is there before it scrolls into view.
              i < first - 1 || i > last + 1 ? null : (
                <div
                  key={i}
                  className="pdf-page"
                  role="img"
                  aria-label={`Halaman ${i + 1}`}
                  style={{
                    top: tops[i] * zoom,
                    left: ((width - pageWidth) / 2) * zoom,
                    width: pageWidth * zoom,
                    height: pageWidth * ratio * zoom,
                  }}
                >
                  <PdfPage pdf={pdf} index={i} close={zoom > 1.2 && i >= first && i <= last} />
                </div>
              ),
            )}
        </div>
      </div>
      {ratios.length > 1 && (
        <p className="page-count" aria-hidden data-shown={scrolling}>
          {current + 1} / {ratios.length}
        </p>
      )}
    </div>
  )
}

/** Drawn again with more detail when it is zoomed in. */
function PdfPage({ pdf, index, close }: { pdf: OpenPdf; index: number; close: boolean }) {
  const plain = usePageImage(pdf, index, 1600)
  const sharp = usePageImage(pdf, index, 3200, close)
  return <BlobImage blob={close && sharp ? sharp : plain} alt="" />
}
