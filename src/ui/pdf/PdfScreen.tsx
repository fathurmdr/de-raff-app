import {
  ArrowLeft,
  Combine,
  FileImage,
  FileLock2,
  ImageDown,
  LayoutGrid,
  Minimize2,
  RefreshCw,
  Scissors,
  Signature,
  Stamp,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useState, type ComponentType } from 'react'
import { back, go } from '../../lib/router'
import { handOver, type Carried } from './carry'
import { TabBar } from '../TabBar'
import { ArrangeTool } from './ArrangeTool'
import { CompressTool } from './CompressTool'
import { ImagesTool } from './ImagesTool'
import { MergeTool } from './MergeTool'
import { PasswordTool } from './PasswordTool'
import { ConvertPicturesTool, ShrinkPicturesTool } from './PictureTool'
import { SignTool } from './SignTool'
import { SplitTool } from './SplitTool'
import { WatermarkTool } from './WatermarkTool'
import './pdf.css'

interface Tool {
  id: string
  name: string
  about: string
  icon: LucideIcon
  view: ComponentType
}

const PDF_TOOLS: Tool[] = [
  { id: 'gabung', name: 'Gabung', about: 'Beberapa PDF jadi satu', icon: Combine, view: MergeTool },
  { id: 'pisah', name: 'Pisah', about: 'Ambil atau pecah halaman', icon: Scissors, view: SplitTool },
  { id: 'atur', name: 'Atur halaman', about: 'Urutin, putar, hapus', icon: LayoutGrid, view: ArrangeTool },
  { id: 'kecilin', name: 'Kecilin', about: 'Ukuran file lebih ringan', icon: Minimize2, view: CompressTool },
  { id: 'ttd', name: 'Tanda tangan', about: 'Gambar atau dari foto', icon: Signature, view: SignTool },
  { id: 'watermark', name: 'Watermark', about: 'Tulis dipakai buat apa', icon: Stamp, view: WatermarkTool },
  { id: 'password', name: 'Password', about: 'Kunci atau buka kunci', icon: FileLock2, view: PasswordTool },
]

/** These start from pictures, so a PDF from another tool is of no use here. */
const PICTURE_TOOLS: Tool[] = [
  { id: 'kompres-gambar', name: 'Kompres gambar', about: 'Atur ukuran maksimal', icon: ImageDown, view: ShrinkPicturesTool },
  { id: 'ubah-format', name: 'Ubah format', about: 'JPG, PNG, atau WebP', icon: RefreshCw, view: ConvertPicturesTool },
  { id: 'gambar', name: 'Gambar ke PDF', about: 'Foto jadi halaman PDF', icon: FileImage, view: ImagesTool },
]

export function PdfScreen({ tool }: { tool?: string }) {
  const [carried, setCarried] = useState<Carried | null>(handOver.peek)
  const current = [...PDF_TOOLS, ...PICTURE_TOOLS].find((t) => t.id === tool)

  if (current) {
    return (
      <div className="screen">
        <header className="top">
          <button className="icon-button" aria-label="Kembali" onClick={() => back({ screen: 'pdf' })}>
            <ArrowLeft />
          </button>
          <h1 className="tool-title">{current.name}</h1>
        </header>
        <current.view />
      </div>
    )
  }

  return (
    <div className="screen">
      <header className="home-head">
        <h1>Dokumen</h1>
      </header>
      <main className="content">
        {carried && (
          <div className="carried">
            <p>
              Lanjut pakai <strong>{carried.name}.pdf</strong>. Pilih tool-nya.
            </p>
            <button
              className="icon-button"
              aria-label="Batal pakai file ini"
              onClick={() => {
                handOver.clear()
                setCarried(null)
              }}
            >
              <X />
            </button>
          </div>
        )}
        <ToolGroup title="PDF" tools={PDF_TOOLS} />
        {!carried && <ToolGroup title="Gambar" tools={PICTURE_TOOLS} />}
        <p className="quiet tools-note">File diproses di perangkat ini. Nggak ada yang di-upload.</p>
      </main>
      <TabBar />
    </div>
  )
}

function ToolGroup({ title, tools }: { title: string; tools: Tool[] }) {
  return (
    <section className="tool-group" aria-label={title}>
      <h2>{title}</h2>
      <ul className="tool-list">
        {tools.map(({ id, name, about, icon: Icon }) => (
          <li key={id}>
            <button className="tool-card" onClick={() => go({ screen: 'pdf', tool: id })}>
              <Icon aria-hidden strokeWidth={1.75} />
              <strong>{name}</strong>
              <span>{about}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
