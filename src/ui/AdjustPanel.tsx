import { NO_ADJUST, isAdjusted, type Adjust } from '../imaging/adjust'
import type { Look } from '../imaging/enhance'

type Key = keyof Adjust
const NAMES: Record<Key, string> = {
  strength: 'Kekuatan',
  brightness: 'Terang',
  contrast: 'Kontras',
  saturation: 'Warna',
  weight: 'Ketebalan teks',
}

/** Only the controls that do something for this look. */
const CONTROLS: Record<Look, Key[]> = {
  auto: ['strength', 'brightness', 'contrast', 'saturation'],
  color: ['strength', 'brightness', 'contrast', 'saturation'],
  ai: ['strength', 'brightness', 'contrast', 'saturation'],
  gray: ['strength', 'brightness', 'contrast'],
  bw: ['weight'],
  original: ['brightness', 'contrast', 'saturation'],
}

export function AdjustPanel({
  look,
  adjust,
  onChange,
  onClose,
}: {
  look: Look
  adjust: Adjust
  onChange: (adjust: Adjust) => void
  onClose: () => void
}) {
  return (
    <section className="adjust" aria-label="Atur filter">
      {CONTROLS[look].map((key) => {
        const percent = Math.round(adjust[key] * 100)
        return (
          <label key={key}>
            <span>{NAMES[key]}</span>
            <input
              type="range"
              aria-label={NAMES[key]}
              min={key === 'strength' ? 0 : -100}
              max={100}
              value={percent}
              onChange={(e) => onChange({ ...adjust, [key]: Number(e.target.value) / 100 })}
            />
            <output>{percent}</output>
          </label>
        )
      })}
      <div className="adjust-actions">
        <button className="pill" disabled={!isAdjusted(adjust)} onClick={() => onChange(NO_ADJUST)}>
          Reset
        </button>
        <button className="pill" onClick={onClose}>
          Selesai
        </button>
      </div>
    </section>
  )
}
