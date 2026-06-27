import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

function reportRuntimeError(label: string, error: unknown) {
  console.error(`[runtime] ${label}`, error)
}

window.addEventListener('error', (event) => {
  if (event instanceof ErrorEvent) reportRuntimeError('window-error', event.error ?? event.message)
})

window.addEventListener('unhandledrejection', (event) => {
  reportRuntimeError('unhandled-rejection', event.reason)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if ('serviceWorker' in navigator) {
  if ('__TAURI_INTERNALS__' in window) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        registrations.forEach((registration) => {
          void registration.unregister()
        })
      })
      .catch((error) => reportRuntimeError('service-worker-cleanup', error))
  } else {
    window.addEventListener('load', () => {
      const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href)
      navigator.serviceWorker
        .register(new URL('sw.js', baseUrl).toString(), {
          scope: baseUrl.pathname,
          updateViaCache: 'none',
        })
        .catch(() => undefined)
    })
  }
}
