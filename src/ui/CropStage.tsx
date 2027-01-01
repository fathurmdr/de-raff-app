import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { isConvex } from '../imaging/geometry'
import type { Point, Quad } from '../imaging/types'

const LOUPE = 116
const ZOOM = 2.5
const CORNER_NAMES = ['kiri atas', 'kanan atas', 'kanan bawah', 'kiri bawah']
const SIDE_NAMES = ['atas', 'kanan', 'bawah', 'kiri']

const clamp = (v: number) => Math.min(1, Math.max(0, v))

/** The photo with a draggable outline. Corners are fractions of the photo size. */
export function CropStage({
  src,
  corners,
  onChange,
}: {
  src: string
  corners: Quad
  onChange: (corners: Quad) => void
}) {
  const areaRef = useRef<HTMLDivElement>(null)
  const [natural, setNatural] = useState<{ width: number; height: number }>()
  const [area, setArea] = useState({ width: 0, height: 0 })
  const [drag, setDrag] = useState<{ handles: number[]; start: Point; from: Quad }>()

  useLayoutEffect(() => {
    const el = areaRef.current!
    const observer = new ResizeObserver(() => setArea({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const scale = natural ? Math.min(area.width / natural.width, area.height / natural.height) : 0
  const w = (natural?.width ?? 0) * scale
  const h = (natural?.height ?? 0) * scale

  function move(from: Quad, handles: number[], dx: number, dy: number) {
    const next = from.map((p, i) =>
      handles.includes(i) ? { x: clamp(p.x + dx), y: clamp(p.y + dy) } : p,
    ) as Quad
    // A crossed or folded outline can't be straightened, so stop right before that.
    if (isConvex(next)) onChange(next)
  }

  const handleProps = (handles: number[], label: string) => ({
    'aria-label': label,
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDrag({ handles, start: { x: e.clientX, y: e.clientY }, from: corners })
    },
    onPointerMove: (e: PointerEvent) => {
      if (drag) move(drag.from, drag.handles, (e.clientX - drag.start.x) / w, (e.clientY - drag.start.y) / h)
    },
    onPointerUp: () => setDrag(undefined),
    onPointerCancel: () => setDrag(undefined),
    onKeyDown: (e: KeyboardEvent) => {
      const step = e.shiftKey ? 10 : 2
      const [dx, dy] =
        { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? []
      if (dx === undefined || dy === undefined) return
      e.preventDefault()
      move(corners, handles, dx / w, dy / h)
    },
  })

  const focus = drag?.handles.length === 1 ? corners[drag.handles[0]] : undefined

  return (
    <div className="crop-area" ref={areaRef}>
      <div className="crop-photo" style={{ width: w, height: h }}>
        <img
          src={src}
          alt="Foto asli"
          draggable={false}
          onLoad={(e) =>
            setNatural({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })
          }
        />
        {natural && (
          <>
            <svg viewBox={`0 0 ${w} ${h}`} aria-hidden>
              <path
                className="crop-shade"
                fillRule="evenodd"
                d={`M0 0H${w}V${h}H0Z M${corners.map((p) => `${p.x * w} ${p.y * h}`).join('L')}Z`}
              />
              <polygon points={corners.map((p) => `${p.x * w},${p.y * h}`).join(' ')} />
            </svg>
            {SIDE_NAMES.map((name, i) => {
              const a = corners[i]
              const b = corners[(i + 1) % 4]
              const angle = Math.atan2((b.y - a.y) * h, (b.x - a.x) * w)
              return (
                <button
                  key={name}
                  className="handle side"
                  style={{
                    left: ((a.x + b.x) / 2) * w,
                    top: ((a.y + b.y) / 2) * h,
                    rotate: `${angle}rad`,
                  }}
                  {...handleProps([i, (i + 1) % 4], `Geser sisi ${name}`)}
                />
              )
            })}
            {corners.map((p, i) => (
              <button
                key={CORNER_NAMES[i]}
                className="handle corner"
                style={{ left: p.x * w, top: p.y * h }}
                {...handleProps([i], `Geser sudut ${CORNER_NAMES[i]}`)}
              />
            ))}
          </>
        )}
      </div>
      {focus && (
        // The finger covers the corner, so show it enlarged on the opposite side.
        <div
          className="loupe"
          aria-hidden
          style={{
            width: LOUPE,
            height: LOUPE,
            [focus.x < 0.5 ? 'right' : 'left']: 12,
            backgroundImage: `url(${src})`,
            backgroundSize: `${w * ZOOM}px ${h * ZOOM}px`,
            backgroundPosition: `${LOUPE / 2 - focus.x * w * ZOOM}px ${LOUPE / 2 - focus.y * h * ZOOM}px`,
          }}
        />
      )}
    </div>
  )
}
