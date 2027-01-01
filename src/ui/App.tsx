import { lazy, Suspense } from 'react'
import { useRoute } from '../lib/router'
import { useUpdate } from '../lib/update'
import { CameraScreen } from './CameraScreen'
import { DocScreen } from './DocScreen'
import { EditScreen } from './EditScreen'
import { HomeScreen } from './HomeScreen'
import { QrScreen } from './QrScreen'
import { TextScreen } from './TextScreen'
import { UpdateNotice } from './UpdateNotice'

// A chunk of its own, so the scanner doesn't wait for the PDF tools.
const PdfScreen = lazy(() => import('./pdf/PdfScreen').then((m) => ({ default: m.PdfScreen })))

export function App() {
  const update = useUpdate()
  const atHome = useRoute().screen === 'home'
  return (
    <>
      <Screen />
      {update.ready && atHome && <UpdateNotice onUpdate={update.apply} />}
    </>
  )
}

function Screen() {
  const route = useRoute()
  switch (route.screen) {
    case 'home':
      return <HomeScreen />
    case 'camera':
      return <CameraScreen docId={route.docId} />
    case 'qr':
      return <QrScreen />
    case 'text':
      return <TextScreen />
    case 'doc':
      return <DocScreen key={route.docId} docId={route.docId} />
    case 'edit':
      return <EditScreen key={route.pageId} pageId={route.pageId} step={route.step} />
    case 'pdf':
      return (
        <Suspense fallback={<div className="screen" />}>
          <PdfScreen key={route.tool} tool={route.tool} />
        </Suspense>
      )
  }
}
