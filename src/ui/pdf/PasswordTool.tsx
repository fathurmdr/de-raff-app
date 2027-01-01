import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import type { OpenPdf } from '../../pdf/open'
import { lock } from '../../pdf/tools'
import { Busy } from '../common'
import { fileSize, PageThumb, PickPdf, Problem, useRun, useSinglePdf } from './parts'
import { ResultView } from './ResultView'

export function PasswordTool() {
  const { pdf, input } = useSinglePdf()
  return pdf ? (
    <Password pdf={pdf} />
  ) : (
    <PickPdf input={input} hint="Kunci PDF pakai password, atau buka kunci file yang password-nya kamu tahu." />
  )
}

function Password({ pdf }: { pdf: OpenPdf }) {
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const { run, busy, error, result, clear } = useRun()

  const save = () =>
    run('Mengunci PDF', async () => ({
      name: `${pdf.name} terkunci`,
      file: await lock(pdf.file, password),
      password,
      note: 'Simpan password-nya baik-baik. Kalau lupa, file ini nggak bisa dibuka lagi, termasuk sama app ini.',
    }))

  const open = () =>
    run('Membuka kunci', async () => ({
      name: `${pdf.name} tanpa password`,
      file: pdf.file,
      note: 'File ini sekarang bisa dibuka siapa saja.',
    }))

  return (
    <>
      <main className="content stack">
        <Problem>{error}</Problem>
        <div className="file-row">
          <span className="doc-cover">
            <PageThumb pdf={pdf} index={0} />
          </span>
          <span className="doc-info">
            <strong>{pdf.name}</strong>
            <span>
              {pdf.pageCount} halaman, {fileSize(pdf.file.size)}
              {pdf.wasLocked && ', dikunci'}
            </span>
          </span>
        </div>
        {pdf.wasLocked && (
          <button className="button" onClick={() => void open()}>
            Hapus password-nya
          </button>
        )}
        <form
          id="lock"
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <label className="field">
            {pdf.wasLocked ? 'Atau ganti password' : 'Password baru'}
            <span className="with-button">
              <input
                type={shown ? 'text' : 'password'}
                value={password}
                autoComplete="new-password"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={100}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={shown ? 'Sembunyiin password' : 'Lihat password'}
                onClick={() => setShown(!shown)}
              >
                {shown ? <EyeOff /> : <Eye />}
              </button>
            </span>
          </label>
          <p className="quiet">Minimal 6 karakter. Makin panjang makin susah ditebak. Dikunci pakai AES-256.</p>
        </form>
      </main>
      <footer className="bar">
        <button form="lock" className="button primary grow" disabled={password.length < 6}>
          Kunci PDF
        </button>
      </footer>
      {busy && <Busy>{busy}</Busy>}
      {result && <ResultView result={result} onClose={clear} />}
    </>
  )
}
