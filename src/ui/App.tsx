import { useRoute } from '../lib/router'
import { CameraScreen } from './CameraScreen'
import { DocScreen } from './DocScreen'
import { EditScreen } from './EditScreen'
import { HomeScreen } from './HomeScreen'
import { QrScreen } from './QrScreen'
import { TextScreen } from './TextScreen'

export function App() {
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
  }
}
