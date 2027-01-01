import { distance } from '../imaging/geometry'
import type { Quad } from '../imaging/types'

export interface TextLine {
  quad: Quad
  text: string
}

/**
 * Puts pieces of text in reading order. Pieces next to each other share a line, and a
 * larger gap becomes an empty line. Works for a tilted photo too. Quads are in pixels.
 */
export function toRows<T extends { quad: Quad }>(pieces: T[]): { row: T[]; gap: boolean }[] {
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

export const toText = (lines: TextLine[]) =>
  toRows(lines.filter((l) => l.text))
    .map(({ row, gap }) => (gap ? '\n' : '') + row.map((l) => l.text).join(' '))
    .join('\n')
