import { useEffect, useRef, useState } from 'react'
import type { Job, Progress } from '../enhance'

/** How long a page took last time on this device, in ms, and a first guess. */
const TIMES: Record<Job, { key: string; guess: number }> = {
  ai: { key: 'de-raff-ai-ms', guess: 12_000 },
  smooth: { key: 'de-raff-smooth-ms', guess: 180_000 },
}
const LABELS: Record<Job, Record<Progress['stage'], string>> = {
  ai: { download: 'Mengunduh model AI', start: 'Menyiapkan AI', clean: 'Membersihkan halaman' },
  smooth: { download: 'Mengunduh model penghalus', start: 'Menyiapkan penghalus', clean: 'Menghaluskan halaman' },
}

const lastTime = (job: Job) => {
  try {
    return Number(localStorage.getItem(TIMES[job].key)) || TIMES[job].guess
  } catch {
    return TIMES[job].guess
  }
}

export function rememberTime(job: Job, ms: number) {
  try {
    localStorage.setItem(TIMES[job].key, String(Math.round(ms)))
  } catch {
    // Without storage the bar just starts from the first guess every time.
  }
}

/** "sekitar 2 menit lagi", or nothing when it is nearly done. */
function timeLeft(ms: number): string | undefined {
  if (ms < 15_000) return undefined
  return ms < 60_000 ? 'Kurang dari 1 menit lagi' : `Sekitar ${Math.round(ms / 60_000)} menit lagi`
}

/**
 * Progress of a model. A model only reports in between its networks, so the bar
 * moves along at the pace of the last page, and corrects itself at every report.
 */
export function AiProgress({ job, progress, onCancel }: { job: Job; progress: Progress; onCancel: () => void }) {
  const { stage, fraction } = progress
  const [shown, setShown] = useState(0)
  const started = useRef(0)
  const total = useRef(0)
  const [left, setLeft] = useState<string>()

  useEffect(() => {
    if (stage !== 'clean') return
    const now = performance.now()
    if (fraction === 0) {
      started.current = now
      total.current = lastTime(job)
      setShown(0)
    } else {
      total.current = (now - started.current) / fraction
    }
    const timer = setInterval(() => {
      const spent = performance.now() - started.current
      const estimate = spent / total.current
      // Before the first report there is only a guess, and a wrong one is worse than none.
      setLeft(fraction > 0 ? timeLeft(total.current - spent) : undefined)
      setShown((before) => Math.max(before, Math.min(0.97, estimate)))
    }, 100)
    return () => clearInterval(timer)
  }, [job, stage, fraction])

  const value = stage === 'download' ? fraction : stage === 'clean' ? shown : undefined
  const label = LABELS[job][stage]
  return (
    <div className="thinking">
      <span role="status">{label}</span>
      <progress value={value} aria-label={label} />
      {value !== undefined && <span className="quiet">{Math.round(value * 100)}%</span>}
      {stage === 'clean' && left && <span className="quiet">{left}</span>}
      <button className="pill" onClick={onCancel}>
        Batal
      </button>
    </div>
  )
}
