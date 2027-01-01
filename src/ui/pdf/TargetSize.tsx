import { useState } from 'react'
import { fileSize } from './parts'

/** Upload limits are written both as 1000 and as 1024. Counting in 1000 stays under either. */
const UNITS = { KB: 1_000, MB: 1_000_000 }
type Unit = keyof typeof UNITS

/** What the field and the unit next to it say. */
export interface Target {
  text: string
  unit: Unit
}

const LEAST = 20_000
const format = new Intl.NumberFormat('id', { maximumFractionDigits: 2, useGrouping: false })

/** Nothing when the field doesn't hold a usable number. */
export function targetBytes({ text, unit }: Target): number | undefined {
  const value = Number(text.trim().replace(',', '.'))
  return text.trim() && value > 0 && Number.isFinite(value) ? value * UNITS[unit] : undefined
}

export const targetLabel = ({ text, unit }: Target) => `${text.trim().replace('.', ',')} ${unit}`

const toTarget = (bytes: number, unit: Unit): Target => ({ text: format.format(bytes / UNITS[unit]), unit })

/** Round numbers, finer where small steps matter. */
function nice(bytes: number) {
  const step = bytes < 100_000 ? 10_000 : bytes < 1_000_000 ? 50_000 : bytes < 10_000_000 ? 100_000 : 1_000_000
  return Math.max(LEAST, Math.round(bytes / step) * step)
}

/** Half of what it is now. */
export function startTarget(size: number): Target {
  const bytes = nice(size / 2)
  return toTarget(bytes, bytes < UNITS.MB ? 'KB' : 'MB')
}

/** In another unit. A number that makes no sense in the old one was typed with the new one in mind. */
export function switchUnit(target: Target, unit: Unit, size: number): Target {
  const bytes = targetBytes(target)
  return !bytes || bytes > size ? { ...target, unit } : toTarget(bytes, unit)
}

/** The largest size a file may have: a slider for roughly, a field for exactly. `size` is the current size in bytes. */
export function TargetSize({
  value,
  size,
  each,
  onChange,
}: {
  value: Target
  size: number
  /** It counts for every picture on its own. */
  each?: boolean
  onChange: (value: Target) => void
}) {
  const [left, setLeft] = useState(false)
  const bytes = targetBytes(value)
  const wrong = left && !bytes
  const most = Math.max(100_000, size)
  // Each part of the slider multiplies by as much, so small sizes get room too.
  const range = Math.log(most / LEAST)
  const position = bytes ? (Math.log(Math.min(most, Math.max(LEAST, bytes)) / LEAST) / range) * 100 : 0
  return (
    <div className="target" role="group" aria-label="Ukuran maksimal">
      <div className="target-field">
        <label htmlFor="target-size">{each ? 'Ukuran maksimal per gambar' : 'Ukuran maksimal'}</label>
        <span className="target-input">
          <input
            id="target-size"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            maxLength={6}
            value={value.text}
            aria-invalid={wrong}
            onFocus={(e) => {
              setLeft(false)
              e.target.select()
            }}
            onBlur={() => setLeft(true)}
            onChange={(e) => onChange({ ...value, text: e.target.value })}
          />
          <select aria-label="Satuan" value={value.unit} onChange={(e) => onChange(switchUnit(value, e.target.value as Unit, size))}>
            <option>KB</option>
            <option>MB</option>
          </select>
        </span>
      </div>
      <input
        type="range"
        aria-label="Atur ukuran maksimal"
        aria-valuetext={bytes ? targetLabel(value) : undefined}
        min={0}
        max={100}
        step={0.5}
        value={position}
        onChange={(e) => onChange(toTarget(nice(LEAST * Math.exp((range * e.target.valueAsNumber) / 100)), value.unit))}
      />
      {wrong ? (
        <p role="alert" className="error-text">
          Masukkan angka, misalnya 200.
        </p>
      ) : (
        <p className="quiet">
          {each ? 'Gambar terbesar' : 'Ukuran sekarang'} {fileSize(size)}
        </p>
      )}
    </div>
  )
}
