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
  ShieldCheck,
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
import { CheckTool } from './CheckTool'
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
  icon: LucideIcon
  view: ComponentType
}

const PDF_TOOLS: Tool[] = [
  { id: 'gabung', name: 'Gabung PDF', icon: Combine, view: MergeTool },
  { id: 'pisah', name: 'Pisah PDF', icon: Scissors, view: SplitTool },
  { id: 'atur', name: 'Atur halaman', icon: LayoutGrid, view: ArrangeTool },
  { id: 'kompres', name: 'Kompres PDF', icon: Minimize2, view: CompressTool },
  { id: 'ttd', name: 'Tanda tangan', icon: Signature, view: SignTool },
  { id: 'watermark', name: 'Watermark', icon: Stamp, view: WatermarkTool },
  { id: 'password', name: 'Password', icon: FileLock2, view: PasswordTool },
  { id: 'cek', name: 'Cek keaslian', icon: ShieldCheck, view: CheckTool },
]

/** These start from pictures, so a PDF from another tool is of no use here. */
const PICTURE_TOOLS: Tool[] = [
  { id: 'kompres-gambar', name: 'Kompres gambar', icon: ImageDown, view: ShrinkPicturesTool },
  { id: 'ubah-format', name: 'Ubah format', icon: RefreshCw, view: ConvertPicturesTool },
  { id: 'gambar', name: 'Gambar ke PDF', icon: FileImage, view: ImagesTool },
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
              Pilih fitur untuk <strong>{carried.name}.pdf</strong>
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
        <p className="quiet tools-note">File diproses di perangkat ini dan tidak diunggah.</p>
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
        {tools.map(({ id, name, icon: Icon }) => (
          <li key={id}>
            <button className="tool-card" onClick={() => go({ screen: 'pdf', tool: id })}>
              <Icon aria-hidden strokeWidth={1.75} />
              <strong>{name}</strong>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
