import { CircleHelp, FileText, ShieldAlert, ShieldCheck, ShieldX, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Seal } from '../../pdf/seal'
import { Busy } from '../common'
import { handOver } from './carry'
import { Problem } from './parts'

type Verdict = Seal['state'] | 'last' | 'none'

const VERDICTS: Record<Verdict, { icon: LucideIcon; title: string; about: string }> = {
  intact: {
    icon: ShieldCheck,
    title: 'Tidak berubah sejak disegel',
    about: 'Ini tidak membuktikan siapa penyegelnya. Orang lain bisa mengubah PDF, lalu memasang segel baru.',
  },
  last: {
    icon: ShieldAlert,
    title: 'Tidak berubah sejak segel terakhir',
    about: 'Ada tambahan di antara segel pertama dan terakhir. Tambahan itu bisa berupa tanda tangan lain, bisa juga perubahan isi.',
  },
  later: {
    icon: ShieldAlert,
    title: 'Ada tambahan setelah disegel',
    about: 'Bagian yang disegel masih utuh, tetapi file ini ditambah sesudahnya. Tampilannya bisa berbeda dari saat disegel.',
  },
  broken: {
    icon: ShieldX,
    title: 'Berubah setelah disegel',
    about: 'Isi file ini tidak cocok dengan segelnya. Minta file asli dari pengirim.',
  },
  unknown: {
    icon: CircleHelp,
    title: 'Segel tidak bisa diperiksa',
    about: 'Jenis segel ini belum didukung. Coba periksa di Adobe Acrobat.',
  },
  none: {
    icon: CircleHelp,
    title: 'Tidak ada segel digital',
    about: 'Perubahan pada file ini tidak bisa diketahui.',
  },
}

const STATES: Record<Seal['state'], string> = {
  intact: 'Utuh',
  later: 'Ada tambahan sesudahnya',
  broken: 'Tidak cocok',
  unknown: 'Tidak bisa diperiksa',
}

/** One bad seal decides. Otherwise the last one does, but anyone can add a seal after changing something. */
function verdictOf(seals: Seal[]): Verdict {
  if (seals.some((s) => s.state === 'broken')) return 'broken'
  if (seals.some((s) => s.state === 'unknown')) return 'unknown'
  const last = seals.at(-1)?.state ?? 'none'
  return last === 'intact' && seals.length > 1 ? 'last' : last
}

const date = new Intl.DateTimeFormat('id', { dateStyle: 'long', timeStyle: 'short' })

export function CheckTool() {
  const [checked, setChecked] = useState<{ name: string; seals: Seal[] }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function check(name: string, file: Blob) {
    setChecked(undefined)
    setError(undefined)
    setBusy(true)
    try {
      if (!(await file.slice(0, 1024).text()).includes('%PDF-')) throw new Error('Bukan PDF')
      // As it is on the device: even opening and saving it would break the seal.
      const seals = await (await import('../../pdf/seal')).checkSeals(file)
      setChecked({ name: name.replace(/\.pdf$/i, ''), seals })
    } catch (e) {
      console.error(e)
      setError(`${name} tidak bisa dibuka. File mungkin rusak atau bukan PDF.`)
    } finally {
      setBusy(false)
    }
  }

  // A result sent here from another tool.
  useEffect(() => {
    const carried = handOver.take()
    if (carried) void check(carried.name, carried.file)
  }, [])

  const verdict = checked && verdictOf(checked.seals)
  return (
    <>
      <main className="content stack">
        <Problem>{error}</Problem>
        {checked && verdict ? (
          <>
            <Verdict verdict={verdict} name={checked.name} />
            {checked.seals.length > 0 && (
              <ul className="file-list">
                {checked.seals.map((seal, i) => (
                  <li key={i} className="file-row seal-row">
                    <span className="doc-info">
                      <strong>{seal.name ?? 'Penyegel tidak dikenal'}</strong>
                      {seal.name && <span>Nama ini belum dipastikan</span>}
                      {seal.at && <span>{date.format(seal.at)}, menurut jam penyegel</span>}
                      {checked.seals.length > 1 && <span>{STATES[seal.state]}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          !busy && (
            <div className="empty">
              <ShieldCheck size={56} strokeWidth={1.25} aria-hidden />
              <p>Periksa apakah PDF yang disegel pernah diubah.</p>
            </div>
          )
        )}
      </main>
      <footer className="bar">
        <label className="button primary grow">
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="visually-hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void check(file.name, file)
            }}
          />
          <FileText aria-hidden /> {checked ? 'Periksa PDF lain' : 'Pilih PDF'}
        </label>
      </footer>
      {busy && <Busy>Memeriksa segel</Busy>}
    </>
  )
}

function Verdict({ verdict, name }: { verdict: Verdict; name: string }) {
  const { icon: Icon, title, about } = VERDICTS[verdict]
  return (
    <section className="verdict" data-verdict={verdict} role="status">
      <Icon size={44} strokeWidth={1.5} aria-hidden />
      <h2>{title}</h2>
      <p className="verdict-file">{name}.pdf</p>
      <p>{about}</p>
    </section>
  )
}
