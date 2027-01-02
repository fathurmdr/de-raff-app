import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { removeLeftovers } from './lib/leftovers'
import { startUpdates } from './lib/update'
import { App } from './ui/App'
import './styles.css'

startUpdates()
removeLeftovers()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
