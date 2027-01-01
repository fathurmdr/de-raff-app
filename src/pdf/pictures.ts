import { isApplePhone } from '../ui/FileActions'
import { fitPicture, TOP_QUALITY } from './fit'
import { release, toBlob } from './open'

export type Format = 'jpg' | 'png' | 'webp'

export const MIME: Record<Format, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

export interface Picture {
  id: string
  /** Without the extension. */
  name: string
  file: File
  thumb: Blob
  width: number
  height: number
}

/** Canvases above this come out blank on iPhones. Elsewhere it only guards the phone's memory. */
const MAX_PIXELS = isApplePhone ? 16_000_000 : 50_000_000
const THUMB = 360
/** A picture isn't made smaller than this to reach a size. */
const LEAST_SIDE = 480

/** Safari can show WebP but not make it. */
export const canMakeWebp = (() => {
  let answer: Promise<boolean> | undefined
  return () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    return (answer ??= toBlob(canvas, MIME.webp).then((b) => b.type === MIME.webp, () => false))
  }
})()

function draw(source: ImageBitmap, scale: number, format: Format) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.width * scale))
  canvas.height = Math.max(1, Math.round(source.height * scale))
  const ctx = canvas.getContext('2d')!
  if (format === 'jpg') {
    // JPG has no transparency.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

export async function openPicture(file: File): Promise<Picture> {
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  const canvas = draw(bitmap, Math.min(1, THUMB / Math.max(width, height)), 'png')
  bitmap.close()
  const thumb = await toBlob(canvas, MIME.png)
  release(canvas)
  return { id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, ''), file, thumb, width, height }
}

export interface Converted {
  file: Blob
  width: number
  height: number
  fits: boolean
}

/** Changes the format, and stays under `limit` bytes if that is given. */
export async function convert(picture: Picture, format: Format, limit = Infinity): Promise<Converted> {
  const { file, width, height } = picture
  // Nothing to gain from doing it over.
  if (file.type === MIME[format] && file.size <= limit) return { file, width, height, fits: true }
  const bitmap = await createImageBitmap(file)
  try {
    const most = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)))
    const encode = async (scale: number, quality: number) => {
      const canvas = draw(bitmap, most * scale, format)
      const made = await toBlob(canvas, MIME[format], quality)
      const size = { width: canvas.width, height: canvas.height }
      release(canvas)
      // A browser that can't make the format silently makes a PNG.
      if (made.type !== MIME[format]) throw new Error(`Browser ini tidak bisa membuat ${format}`)
      return { file: made, size: made.size, ...size }
    }
    const { made, fits } =
      limit === Infinity
        ? { made: await encode(1, TOP_QUALITY), fits: true }
        : await fitPicture(encode, limit, {
            lossy: format !== 'png',
            least: Math.min(1, LEAST_SIDE / (Math.max(width, height) * most)),
          })
    return { file: made.file, width: made.width, height: made.height, fits }
  } finally {
    bitmap.close()
  }
}
