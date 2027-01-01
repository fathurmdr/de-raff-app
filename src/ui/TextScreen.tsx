import { Copy, Images, RotateCcw, Share2 } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import type { Quad } from '../imaging/types'
import { ocrDownloadSize, TextReader } from '../ocr'
import { toText, type TextLine } from '../ocr/layout'
import { back } from '../lib/router'
import { CameraTop, useCamera, Viewfinder } from './camera'
import { FileButton, Sheet, useCopy } from './common'

/** Small frames while aiming, for speed. The picture that is read is larger, for small print. */
const LIVE_SIDE = 480
const READ_SIDE = 960
const PHOTO_SIDE = 1280
const MAX_PHOTO = 2600

interface Shot {
  id: number
  canvas: HTMLCanvasElement
  /** From the gallery: shown whole. From the camera: exactly what was in the frame. */
  photo: boolean
}

/**
 * Point the frame at some text, tap, and copy. The picture freezes in place and the text
 * in it can be picked line by line. Nothing is saved.
 */
export function TextScreen() {
  const camera = useCamera({ width: 2560, height: 1440 })
  const { videoRef, size, blocked } = camera
  const frameRef = useRef<HTMLDivElement>(null)
  const reader = useRef<TextReader>(null)
  const [download, setDownload] = useState<{ bytes: number; accepted: boolean }>()
  const [fraction, setFraction] = useState(0)
  const [ready, setReady] = useState(false)
  const [found, setFound] = useState<Quad[]>([])
  const [shot, setShot] = useState<Shot>()
  const [message, setMessage] = useState<string>()
  const allowed = download?.accepted ?? false

  useEffect(() => {
    void ocrDownloadSize().then((bytes) => setDownload({ bytes, accepted: bytes === 0 }))
  }, [])

  useEffect(() => {
    if (!allowed) return
    let stopped = false
    const r = new TextReader()
    reader.current = r
    r.ask({ type: 'load' }, (a) => !stopped && a.type === 'download' && setFraction(a.fraction)).then(
      () => !stopped && setReady(true),
      (e) => {
        console.error(e)
        if (!stopped) setMessage('Pembaca teks gagal disiapin. Cek internet, lalu buka lagi.')
      },
    )
    return () => {
      stopped = true
      reader.current = null
      r.close()
    }
  }, [allowed])

  // Marks the text in the frame while aiming. One frame at a time, so slow phones keep up.
  const aiming = ready && !shot && !blocked && size !== undefined
  useEffect(() => {
    if (!aiming) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      const frame = grab(videoRef.current, frameRef.current, LIVE_SIDE)
      if (frame) {
        await reader.current
          ?.ask({ type: 'find', image: pixels(frame), maxSide: LIVE_SIDE }, (a) => {
            if (!stopped && a.type === 'found') setFound(a.quads)
          })
          .catch(console.error)
      }
      if (!stopped) timer = setTimeout(() => void tick(), 60)
    }
    void tick()
    return () => {
      stopped = true
      clearTimeout(timer)
      setFound([])
    }
  }, [aiming, videoRef])

  function shoot() {
    const canvas = grab(videoRef.current, frameRef.current, MAX_PHOTO)
    if (!canvas) return
    videoRef.current?.pause()
    navigator.vibrate?.(20)
    setShot({ id: Date.now(), canvas, photo: false })
  }

  async function openPhoto([file]: File[]) {
    if (!file) return
    setMessage(undefined)
    try {
      const bitmap = await createImageBitmap(file)
      const canvas = draw(bitmap, 0, 0, bitmap.width, bitmap.height, MAX_PHOTO)
      bitmap.close()
      videoRef.current?.pause()
      setShot({ id: Date.now(), canvas, photo: true })
    } catch (e) {
      console.error(e)
      setMessage('Foto nggak bisa dibuka. Coba pakai JPG atau PNG.')
    }
  }

  function retake() {
    setShot(undefined)
    setMessage(undefined)
    void videoRef.current?.play().catch(() => {})
  }

  const hint =
    message ??
    (blocked || !allowed
      ? ''
      : ready
        ? found.length
          ? 'Teksnya ketemu, tekan tombolnya'
          : 'Pasin teksnya di kotak'
        : fraction > 0 && fraction < 1
          ? `Download pembaca teks ${Math.round(fraction * 100)}%`
          : 'Nyiapin pembaca teks')

  return (
    <div className="screen dark camera lens">
      <CameraTop camera={camera} />
      <Viewfinder camera={camera} hint={shot ? '' : hint} onFiles={(f) => void openPhoto(f)}>
        <div ref={frameRef} className="lens-frame">
          {!shot && <Marks quads={found} />}
        </div>
      </Viewfinder>
      {shot && ready && reader.current ? (
        <Result key={shot.id} shot={shot} reader={reader.current} onRetake={retake} />
      ) : (
        <footer className="shutter-bar">
          <FileButton className="icon-button" label="Pilih dari galeri" single onFiles={(f) => void openPhoto(f)}>
            <Images aria-hidden />
          </FileButton>
          {!blocked && (
            <button className="shutter" aria-label="Ambil teks" disabled={!aiming} onClick={shoot} />
          )}
        </footer>
      )}
      {download && !allowed && (
        // Without the reader there is nothing to do here, so closing goes back.
        <Sheet title="Download pembaca teks?" onClose={() => download.accepted || back({ screen: 'home' })}>
          <p>
            Ukurannya paling banyak {Math.ceil(download.bytes / 1_000_000)} MB dan cukup sekali. Habis itu teksnya
            dibaca di perangkat ini, tanpa internet.
          </p>
          <div className="sheet-actions">
            <form method="dialog">
              <button className="button">Nanti aja</button>
            </form>
            <button className="button primary" onClick={() => setDownload({ ...download, accepted: true })}>
              Download
            </button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

const points = (quad: Quad) => quad.map((p) => `${p.x * 1000},${p.y * 1000}`).join(' ')

function Marks({ quads }: { quads: Quad[] }) {
  return (
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
      {quads.map((quad, i) => (
        <polygon key={i} points={points(quad)} />
      ))}
    </svg>
  )
}

function Result({ shot, reader, onRetake }: { shot: Shot; reader: TextReader; onRetake: () => void }) {
  const { canvas, photo } = shot
  /** `text` is missing for lines that are still being read. */
  const [lines, setLines] = useState<{ quad: Quad; text?: string }[]>()
  const [done, setDone] = useState(false)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set())
  const [edited, setEdited] = useState<string>()
  const { copied, copy } = useCopy()
  const holder = useRef<HTMLDivElement>(null)

  useEffect(() => {
    holder.current?.prepend(canvas)
    return () => canvas.remove()
  }, [canvas])

  useEffect(() => {
    let stopped = false
    reader
      .ask({ type: 'read', image: pixels(canvas), maxSide: photo ? PHOTO_SIDE : READ_SIDE }, (a) => {
        if (stopped) return
        if (a.type === 'found') setLines(a.quads.map((quad) => ({ quad })))
        if (a.type === 'text') setLines((all) => all?.map((l, i) => (i === a.index ? { ...l, text: a.text } : l)))
      })
      .then(
        () => !stopped && setDone(true),
        (e) => {
          console.error(e)
          if (!stopped) setFailed(true)
        },
      )
    return () => {
      stopped = true
    }
  }, [canvas, photo, reader])

  const readable = (lines ?? []).flatMap(({ quad, text }, i): (TextLine & { i: number })[] =>
    text ? [{ i, text, quad: quad.map((p) => ({ x: p.x * canvas.width, y: p.y * canvas.height })) as Quad }] : [],
  )
  const text = edited ?? toText(picked.size ? readable.filter((l) => picked.has(l.i)) : readable)

  const pick = usePick(holder, (i, on) => {
    setEdited(undefined)
    setPicked((old) => {
      const next = new Set(old)
      if (on) next.add(i)
      else next.delete(i)
      return next
    })
  }, picked)

  return (
    <>
      <div className={photo ? 'lens-shot photo' : 'lens-shot'}>
        <div
          ref={holder}
          className="lens-picture"
          style={{ aspectRatio: `${canvas.width} / ${canvas.height}`, '--ratio': canvas.width / canvas.height } as object}
        >
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" {...pick}>
            {lines?.map(({ quad, text: t }, i) =>
              t === '' ? null : (
                <polygon
                  key={i}
                  data-line={i}
                  className={t === undefined ? 'waiting' : picked.size && !picked.has(i) ? 'off' : ''}
                  points={points(quad)}
                />
              ),
            )}
          </svg>
        </div>
      </div>
      <section className="lens-panel" aria-label="Hasil">
        {failed ? (
          <p role="alert">Teksnya gagal dibaca. Coba foto lagi.</p>
        ) : done && !readable.length ? (
          <p role="status">Nggak ada teks yang kebaca. Coba lebih dekat, atau cari tempat yang lebih terang.</p>
        ) : (
          <>
            <p className="quiet" role="status">
              {!done
                ? 'Membaca teks'
                : picked.size
                  ? `${picked.size} bagian dipilih`
                  : 'Tap atau geser di foto buat milih sebagian'}
            </p>
            <textarea
              aria-label="Teks dari foto"
              value={text}
              readOnly={!done}
              onChange={(e) => setEdited(e.target.value)}
              spellCheck={false}
            />
          </>
        )}
        <div className="lens-actions">
          <button className="tool" onClick={onRetake}>
            <RotateCcw aria-hidden /> Ulang
          </button>
          {text && 'share' in navigator && (
            <button className="tool" onClick={() => void navigator.share({ text }).catch(() => {})}>
              <Share2 aria-hidden /> Bagikan
            </button>
          )}
          <button className="button primary grow" disabled={!text} onClick={() => void copy(text)}>
            <Copy aria-hidden /> <span aria-live="polite">{copied ?? (picked.size ? 'Salin pilihan' : 'Salin semua')}</span>
          </button>
        </div>
      </section>
    </>
  )
}

/** Tap a line to pick it or let it go, or slide over several lines at once. */
function usePick(
  holder: RefObject<HTMLDivElement | null>,
  set: (line: number, on: boolean) => void,
  picked: ReadonlySet<number>,
) {
  const drag = useRef<{ on: boolean; seen: Set<number> } | null>(null)
  const lineAt = (e: PointerEvent) => {
    const target = document.elementFromPoint(e.clientX, e.clientY)
    const line = holder.current?.contains(target) ? target?.getAttribute('data-line') : null
    return line == null ? undefined : Number(line)
  }
  const visit = (line: number | undefined) => {
    if (line === undefined || !drag.current || drag.current.seen.has(line)) return
    drag.current.seen.add(line)
    set(line, drag.current.on)
  }
  return {
    onPointerDown: (e: PointerEvent) => {
      const line = lineAt(e)
      drag.current = { on: line === undefined || !picked.has(line), seen: new Set() }
      visit(line)
    },
    onPointerMove: (e: PointerEvent) => visit(lineAt(e)),
    onPointerUp: () => void (drag.current = null),
    onPointerCancel: () => void (drag.current = null),
  }
}

/** Cuts out the part of the video that shows inside the frame. */
function grab(video: HTMLVideoElement | null, frame: HTMLElement | null, maxSide: number) {
  if (!video?.videoWidth || !frame) return null
  const v = video.getBoundingClientRect()
  const f = frame.getBoundingClientRect()
  // The video covers its box, so some of it falls outside.
  const scale = Math.max(v.width / video.videoWidth, v.height / video.videoHeight)
  const x = (f.left - v.left - (v.width - video.videoWidth * scale) / 2) / scale
  const y = (f.top - v.top - (v.height - video.videoHeight * scale) / 2) / scale
  return draw(video, x, y, f.width / scale, f.height / scale, maxSide)
}

function draw(source: CanvasImageSource, x: number, y: number, width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height)
  return canvas
}

const pixels = (canvas: HTMLCanvasElement) =>
  canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height)
