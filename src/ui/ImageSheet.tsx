import { useMemo } from 'react'
import { fileName } from '../lib/pdf'
import type { Page } from '../lib/store'
import { Sheet } from './common'
import { FileActions, isApplePhone } from './FileActions'

const sizeFormat = new Intl.NumberFormat('id', { maximumFractionDigits: 1 })

/** What a page is called when it is saved on its own. */
export const imageName = (docName: string, index: number, count: number) =>
  count > 1 ? `${docName} hal ${index + 1}` : docName

/** Where the image ends up. A website can't write to the photo gallery by itself. */
const WHERE = isApplePhone
  ? 'Biar masuk ke app Foto: tap Bagikan, terus pilih Simpan Gambar.'
  : 'Masuk ke folder Download. Di Android biasanya langsung kelihatan di Galeri, album Download.'

/** Saves one page as a JPG. */
export function ImageSheet({
  name,
  page,
  onClose,
}: {
  name: string
  page: Pick<Page, 'result' | 'width' | 'height'>
  onClose: () => void
}) {
  const file = useMemo(
    () => new File([page.result], fileName(name, 'jpg'), { type: 'image/jpeg' }),
    [name, page],
  )
  return (
    <Sheet title="Simpan atau bagikan gambar" onClose={onClose}>
      <p className="quiet">
        JPG, {page.width} x {page.height} piksel, {sizeFormat.format(file.size / 1_000_000)} MB
      </p>
      <p>{WHERE}</p>
      <FileActions file={file} label="Simpan JPG" />
    </Sheet>
  )
}
