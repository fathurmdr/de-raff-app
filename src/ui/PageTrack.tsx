import type { CSSProperties, ReactNode } from 'react'
import { BlobImage } from './common'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
/** How long turning a page takes. */
export const SLIDE_MS = reduced.matches ? 0 : 220

interface Props {
  before?: Blob
  after?: Blob
  /** How far the finger has dragged, or nothing when it is not down. */
  offset?: number
  /** Set while moving on to the next (1) or previous (-1) page. */
  turning?: 1 | -1
  children: ReactNode
}

/** The current page with its neighbours next to it, just out of view, moving as one strip. */
export function PageTrack({ before, after, offset, turning, children }: Props) {
  const style: CSSProperties = {
    // --step is the width of one page including the gap, see styles.css.
    transform: `translateX(calc(var(--step) * ${-(turning ?? 0)} + ${offset ?? 0}px))`,
    transition: offset === undefined ? `transform ${SLIDE_MS}ms ease-out` : 'none',
  }
  return (
    <div className="track" style={style}>
      <div className="track-page before" aria-hidden>
        <BlobImage blob={before} alt="" />
      </div>
      <div className="track-page">{children}</div>
      <div className="track-page after" aria-hidden>
        <BlobImage blob={after} alt="" />
      </div>
    </div>
  )
}
