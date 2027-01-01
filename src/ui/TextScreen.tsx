import { Copy, Images, LoaderCircle, RotateCcw, TextSelect } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Quad } from '../imaging/types'
import { ocrDownloadSize, TextReader } from '../ocr'
import { toRows, toText } from '../ocr/layout'
import type { Word } from '../ocr/model'
import { back } from '../lib/router'
import { CameraTop, useCamera, Viewfinder } from './camera'
import { FileButton, Sheet, useCopy } from './common'
import { Drawer } from './Drawer'
import { PickArea, type Range } from './PickArea'

/** Text is looked for at this size. */
const READ_SIDE = 1600
const MAX_PHOTO = 2600

interface Shot {
  id: number
  canvas: HTMLCanvasElement
}

/**
 * Point at some text, tap, and copy it right on the picture. Everything in view is read.
 * Nothing is saved.
 */
export function TextScreen() {
  const [shot, setShot] = useState<Shot>()
  const camera = useCamera({ width: 2560, height: 1440 }, shot !== undefined)
  const { videoRef, size, blocked } = camera
  const reader = useRef<TextReader>(null)
  const [download, setDownload] = useState<{ bytes: number; accepted: boolean }>()
  const [fraction, setFraction] = useState(0)
  const [ready, setReady] = useState(false)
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

  const aiming = ready && !shot && !blocked && size !== undefined

  function shoot() {
    const canvas = grab(videoRef.current, MAX_PHOTO)
    if (!canvas) return
    videoRef.current?.pause()
    navigator.vibrate?.(20)
    setShot({ id: Date.now(), canvas })
  }

  async function openPhoto([file]: File[]) {
    if (!file) return
    setMessage(undefined)
    try {
      const bitmap = await createImageBitmap(file)
      const canvas = draw(bitmap, 0, 0, bitmap.width, bitmap.height, MAX_PHOTO)
      bitmap.close()
      videoRef.current?.pause()
      setShot({ id: Date.now(), canvas })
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
        ? 'Arahin ke teks, lalu jepret'
        : fraction > 0 && fraction < 1
          ? `Download pembaca teks ${Math.round(fraction * 100)}%`
          : 'Nyiapin pembaca teks')

  return (
    <div className="screen dark camera lens">
      <CameraTop camera={camera} />
      <Viewfinder camera={camera} hint={shot ? '' : hint} onFiles={(f) => void openPhoto(f)} />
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

interface Line {
  quad: Quad
  words: Word[]
}

interface Piece extends Word {
  /** Position in reading order. */
  order: number
  line: number
}

/** The frozen picture with its text on top, and a card below it with the text that gets copied. */
function Result({ shot, reader, onRetake }: { shot: Shot; reader: TextReader; onRetake: () => void }) {
  const { canvas } = shot
  const [lines, setLines] = useState<Line[]>([])
  const [progress, setProgress] = useState(0)
  const [done, setDone] = useState(false)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<Range>()
  const [edited, setEdited] = useState<string>()
  const { copied, copy } = useCopy()

  useEffect(() => {
    let stopped = false
    // Kept here until all lines are read, so they show up together.
    const found: Line[] = []
    let count = 0
    reader
      .ask({ type: 'read', image: pixels(canvas), maxSide: READ_SIDE }, (a) => {
        if (stopped) return
        if (a.type === 'found') found.push(...a.quads.map((quad) => ({ quad, words: [] })))
        if (a.type === 'words') {
          found[a.index].words = a.words
          setProgress(++count / found.length)
        }
      })
      .then(
        () => {
          if (stopped) return
          setLines(found.filter((l) => l.words.length))
          setDone(true)
        },
        (e) => {
          console.error(e)
          if (!stopped) setFailed(true)
        },
      )
    return () => {
      stopped = true
    }
  }, [canvas, reader])

  const rows = useMemo(() => {
    const inPixels = lines
      .map((l, line) => ({ ...l, line }))
      .map((l) => ({ ...l, quad: l.quad.map((p) => ({ x: p.x * canvas.width, y: p.y * canvas.height })) as Quad }))
    let order = 0
    return toRows(inPixels).map(({ row, gap }) => ({
      gap,
      row: row.flatMap((line) => line.words.map((w): Piece => ({ ...w, order: order++, line: line.line }))),
    }))
  }, [lines, canvas])
  const pieces = useMemo(() => rows.flatMap((r) => r.row), [rows])

  function pick(next?: Range) {
    setEdited(undefined)
    setPicked(next)
  }

  const text = edited ?? toText(rows, picked && ((w) => w.order >= picked.from && w.order <= picked.to))

  const actions = (
    <>
      <button className="tool" onClick={onRetake}>
        <RotateCcw aria-hidden /> Ulang
      </button>
      <button
        className="button grow"
        disabled={!done || !pieces.length}
        onClick={() => pick({ from: 0, to: pieces.length - 1 })}
      >
        <TextSelect aria-hidden /> Pilih semua
      </button>
    </>
  )
  const menu = (
    <>
      <button onClick={() => void copy(text)}>
        <span aria-live="polite">{copied ?? 'Salin'}</span>
      </button>
      {'share' in navigator && (
        <button onClick={() => void navigator.share({ text }).catch(() => {})}>Bagikan</button>
      )}
    </>
  )

  return (
    <>
      <div className="lens-shot">
        <PickArea
          canvas={canvas}
          words={pieces}
          lines={lines.map((l) => l.quad)}
          range={picked}
          onRange={done ? pick : undefined}
          menu={menu}
        />
        {!done && !failed && (
          // The card below says the same to screen readers.
          <div className="reading" aria-hidden>
            <p>
              <LoaderCircle className="spin" /> Membaca teks{progress > 0 && ` ${Math.round(progress * 100)}%`}
            </p>
          </div>
        )}
      </div>
      {failed || (done && !pieces.length) ? (
        <section className="drawer" aria-label="Hasil">
          <p role={failed ? 'alert' : 'status'}>
            {failed
              ? 'Teksnya gagal dibaca. Coba foto lagi.'
              : 'Nggak ada teks yang kebaca. Coba lebih dekat, atau cari tempat yang lebih terang.'}
          </p>
          <div className="lens-actions">{actions}</div>
        </section>
      ) : (
        <Drawer
          actions={actions}
          header={
            <>
              <p className="quiet" role="status">
                {!done ? 'Membaca teks' : picked ? `${picked.to - picked.from + 1} kata dipilih` : 'Tap teks di foto buat milih'}
              </p>
              {picked && (
                <button className="pill" onClick={() => pick()}>
                  Batal pilih
                </button>
              )}
            </>
          }
        >
          <textarea
            aria-label="Teks dari foto"
            value={text}
            readOnly={!done}
            onChange={(e) => setEdited(e.target.value)}
            spellCheck={false}
          />
          <button className="button" disabled={!text} onClick={() => void copy(text)}>
            <Copy aria-hidden /> <span aria-live="polite">{copied ?? 'Salin teks ini'}</span>
          </button>
        </Drawer>
      )}
    </>
  )
}

/** The part of the video that is on the screen. */
function grab(video: HTMLVideoElement | null, maxSide: number) {
  if (!video?.videoWidth) return null
  // The video covers its box, so some of it falls outside.
  const scale = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight)
  const width = video.clientWidth / scale
  const height = video.clientHeight / scale
  return draw(video, (video.videoWidth - width) / 2, (video.videoHeight - height) / 2, width, height, maxSide)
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
