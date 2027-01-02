import { useEffect, useRef, useState } from 'react'
import type { Progress } from '../enhance'

/** How long cleaning a page took last time on this device, in ms. */
const TIME_KEY = 'de-raff-ai-ms'
const FIRST_GUESS = 12_000

const lastTime = () => {
  try {
    return Number(localStorage.getItem(TIME_KEY)) || FIRST_GUESS
  } catch {
    return FIRST_GUESS
  }
}

export function rememberTime(ms: number) {
  try {
    localStorage.setItem(TIME_KEY, String(Math.round(ms)))
  } catch {
    // Without storage the bar just starts from the first guess every time.
  }
}

/**
 * Progress of the AI filter. A model only reports in between its networks, so the bar
 * moves along at the pace of the last page, and corrects itself at every report.
 */
export function AiProgress({ progress, onCancel }: { progress: Progress; onCancel: () => void }) {
  const { stage, fraction } = progress
  const [shown, setShown] = useState(0)
  const started = useRef(0)
  const total = useRef(FIRST_GUESS)

  useEffect(() => {
    if (stage !== 'clean') return
    const now = performance.now()
    if (fraction === 0) {
      started.current = now
      total.current = lastTime()
      setShown(0)
    } else {
      total.current = (now - started.current) / fraction
    }
    const timer = setInterval(() => {
      const estimate = (performance.now() - started.current) / total.current
      setShown((before) => Math.max(before, Math.min(0.97, estimate)))
    }, 100)
    return () => clearInterval(timer)
  }, [stage, fraction])

  const value = stage === 'download' ? fraction : stage === 'clean' ? shown : undefined
  const label = { download: 'Mengunduh model AI', start: 'Menyiapkan AI', clean: 'Membersihkan halaman' }[stage]
  return (
    <div className="thinking">
      <span role="status">{label}</span>
      <progress value={value} aria-label={label} />
      {value !== undefined && <span className="quiet">{Math.round(value * 100)}%</span>}
      <button className="pill" onClick={onCancel}>
        Batal
      </button>
    </div>
  )
}
