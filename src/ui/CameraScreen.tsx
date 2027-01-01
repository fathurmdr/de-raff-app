import { useImport } from './common'
import { PaperCamera } from './PaperCamera'

export function CameraScreen({ docId }: { docId?: string }) {
  const { progress, error, importFiles } = useImport(docId)
  return <PaperCamera progress={progress} error={error} onFiles={(f) => importFiles(f, { replace: true })} />
}
