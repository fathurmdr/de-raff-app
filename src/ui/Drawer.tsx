import { useRef, useState, type PointerEvent, type ReactNode } from 'react'

/** A finger that moves less than this is a tap. */
const SLOP = 6
/** Dragging further than this opens or closes, less springs back. */
const ENOUGH = 40

/**
 * A card at the bottom that starts out small. Tapping its top or dragging the card up
 * shows `children`. The header and the actions stay in reach either way.
 */
export function Drawer({ header, actions, children }: { header: ReactNode; actions: ReactNode; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  /** Height of the body while a finger drags it. */
  const [height, setHeight] = useState<number>()
  const drag = useRef<{ id: number; y: number; from: number; moved: boolean } | null>(null)
  /** The click that follows a drag must not press the button under the finger. */
  const swallow = useRef(false)

  function onPointerDown(e: PointerEvent) {
    swallow.current = false
    // The text scrolls and selects by itself.
    if (drag.current || body.current!.contains(e.target as Node)) return
    drag.current = { id: e.pointerId, y: e.clientY, from: body.current!.offsetHeight, moved: false }
  }

  function onPointerMove(e: PointerEvent) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    if (!d.moved) {
      if (Math.abs(e.clientY - d.y) < SLOP) return
      d.moved = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    setHeight(Math.max(0, d.from + d.y - e.clientY))
  }

  function onPointerEnd(e: PointerEvent) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    drag.current = null
    setHeight(undefined)
    if (!d.moved) return
    swallow.current = true
    const up = d.y - e.clientY
    if (e.type === 'pointerup' && Math.abs(up) > ENOUGH) setOpen(up > 0)
  }

  return (
    <section
      className={open ? 'drawer open' : 'drawer'}
      aria-label="Hasil"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={(e) => {
        if (swallow.current) e.stopPropagation()
        swallow.current = false
      }}
    >
      <div className="drawer-header">
        <button
          className="drawer-handle"
          aria-label={open ? 'Tutup teks' : 'Lihat teks'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        />
        {header}
      </div>
      <div
        ref={body}
        className="drawer-body"
        inert={!open}
        style={height === undefined ? undefined : { height, transition: 'none' }}
      >
        {children}
      </div>
      <div className="lens-actions">{actions}</div>
    </section>
  )
}
