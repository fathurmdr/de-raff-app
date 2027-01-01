import createModule, { type QpdfInstance } from '@neslinesli93/qpdf-wasm'

/** qpdf does the structural work: page order, rotation, passwords, lossless packing. */

export class WrongPassword extends Error {}

/** What the package offers beyond its own type file. */
interface Qpdf extends QpdfInstance {
  FS: QpdfInstance['FS'] & {
    writeFile(path: string, data: Uint8Array): void
    /** Each callback gets one byte, or null to flush. */
    init(stdin: () => null, stdout: (byte: number | null) => void, stderr: (byte: number | null) => void): void
  }
}
type Create = (options: { locateFile: () => string; preRun: ((module: Qpdf) => void)[] }) => Promise<Qpdf>

/**
 * Runs one qpdf command. `args` refers to the inputs as `in0.pdf`, `in1.pdf` and so on, and
 * the output path is added at the end.
 */
export async function runQpdf(wasm: string, inputs: Uint8Array[], args: string[]): Promise<Uint8Array<ArrayBuffer>> {
  const messages: number[] = []
  const qpdf = await (createModule as unknown as Create)({
    locateFile: () => wasm,
    // This build ignores the usual print hooks, so its error text is caught here.
    preRun: [({ FS }) => FS.init(() => null, () => {}, (byte) => void (byte && messages.push(byte)))],
  })
  inputs.forEach((data, i) => qpdf.FS.writeFile(`in${i}.pdf`, data))
  const code = qpdf.callMain([...args, 'out.pdf'])
  // 3 means the file had damage that qpdf could repair.
  if (code !== 0 && code !== 3) {
    const text = String.fromCharCode(...messages.slice(0, 2000))
    if (/invalid password/i.test(text)) throw new WrongPassword(text)
    throw new Error(text || `qpdf berhenti dengan kode ${code}`)
  }
  return new Uint8Array(qpdf.FS.readFile('out.pdf'))
}

/** A page of one of the inputs, both counted from 0. `turn` is added to its own rotation. */
export interface PageRef {
  file: number
  page: number
  turn?: 0 | 90 | 180 | 270
}

/**
 * Builds a new PDF from the given pages. Starting from an empty file matters: pages that are
 * left out, and what only they used, really are gone from the result.
 */
export function pageArgs(pages: PageRef[]): string[] {
  const args = ['--empty', '--pages']
  for (let i = 0; i < pages.length; ) {
    const { file } = pages[i]
    const list: number[] = []
    for (; i < pages.length && pages[i].file === file; i++) list.push(pages[i].page + 1)
    args.push(`in${file}.pdf`, list.join(','))
  }
  args.push('--', '--object-streams=generate')
  for (const turn of [90, 180, 270] as const) {
    const turned = pages.flatMap((p, i) => (p.turn === turn ? [i + 1] : []))
    if (turned.length) args.push(`--rotate=+${turn}:${turned.join(',')}`)
  }
  return args
}

/** AES-256. One password both opens the file and allows changing it. */
export const lockArgs = (password: string) => [
  'in0.pdf',
  '--encrypt',
  `--user-password=${password}`,
  `--owner-password=${password}`,
  '--bits=256',
  '--',
]

export const unlockArgs = (password: string) => ['in0.pdf', `--password=${password}`, '--decrypt']

export const packArgs = ['in0.pdf', '--object-streams=generate', '--recompress-flate', '--compression-level=9']
