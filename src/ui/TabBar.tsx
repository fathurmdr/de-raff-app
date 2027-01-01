import { Camera, FileText, type LucideIcon } from 'lucide-react'
import { go, useRoute, type Route } from '../lib/router'

/** The main sections of the app. The bar shows up as soon as there is more than one. */
const TABS: { label: string; icon: LucideIcon; route: Route }[] = [
  { label: 'Kamera', icon: Camera, route: { screen: 'home' } },
  { label: 'Dokumen', icon: FileText, route: { screen: 'pdf' } },
]

/** Goes at the bottom of the start screen of each section, not on the screens below it. */
export function TabBar() {
  const { screen } = useRoute()
  if (TABS.length < 2) return null
  return (
    <nav className="tabs" aria-label="Menu utama">
      {TABS.map(({ label, icon: Icon, route }) => (
        <button
          key={label}
          className="tab"
          aria-current={route.screen === screen ? 'page' : undefined}
          // Replaces, so back leaves the app instead of walking through every tab visited.
          onClick={() => route.screen !== screen && go(route, { replace: true })}
        >
          <Icon aria-hidden /> {label}
        </button>
      ))}
    </nav>
  )
}
