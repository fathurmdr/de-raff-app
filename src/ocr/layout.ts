import { distance } from '../imaging/geometry'
import type { Quad } from '../imaging/types'

/** One line on the page. `gap` means there is an empty line above it. */
export interface Row<T> {
  row: T[]
  gap: boolean
}

/**
 * Puts pieces of text in reading order. Pieces next to each other share a line, and a
 * larger gap becomes an empty line. Works for a tilted photo too. Quads are in pixels.
 */
export function toRows<T extends { quad: Quad }>(pieces: T[]): Row<T>[] {
  if (!pieces.length) return []
  const angles = pieces.map(({ quad: [a, b] }) => Math.atan2(b.y - a.y, b.x - a.x)).sort((a, b) => a - b)
  const angle = angles[angles.length >> 1]
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const placed = pieces
    .map((piece) => {
      const [tl, tr, br, bl] = piece.quad
      const cx = (tl.x + tr.x + br.x + bl.x) / 4
      const cy = (tl.y + tr.y + br.y + bl.y) / 4
      return { piece, x: cx * cos + cy * sin, y: cy * cos - cx * sin, h: Math.min(distance(tl, bl), distance(tl, tr)) }
    })
    .sort((a, b) => a.y - b.y)

  const rows: { y: number; h: number; items: typeof placed }[] = []
  for (const item of placed) {
    const row = rows.at(-1)
    if (row && item.y - row.y < 0.5 * Math.min(row.h, item.h)) {
      row.items.push(item)
      row.y = row.items.reduce((sum, i) => sum + i.y, 0) / row.items.length
      row.h = Math.max(row.h, item.h)
    } else rows.push({ y: item.y, h: item.h, items: [item] })
  }
  return rows.map(({ y, h, items }, i) => {
    const above = rows[i - 1]
    return {
      row: items.sort((a, b) => a.x - b.x).map((item) => item.piece),
      gap: above !== undefined && y - h / 2 - (above.y + above.h / 2) > 0.6 * Math.min(h, above.h),
    }
  })
}

/** The text of the rows, or of only the picked pieces in them. */
export function toText<T extends { text: string }>(rows: Row<T>[], picked: (piece: T) => boolean = () => true): string {
  let text = ''
  let before = -1
  rows.forEach(({ row, gap }, i) => {
    const line = row.filter(picked).map((p) => p.text).join(' ')
    if (!line) return
    if (text) text += gap && before === i - 1 ? '\n\n' : '\n'
    text += line
    before = i
  })
  return text
}
