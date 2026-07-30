import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './pdfRuntimeCompat'
import './index.css'
import App from './App.tsx'
import { NativeButton } from './ui/native'
import { trackProductEvent } from './modules/backendHooks'

const CURRENT_RUNTIME_CACHE = `random-token-studio-${import.meta.env.VITE_APP_BUILD_ID}`
const isDesktopRuntime = '__TAURI_INTERNALS__' in window

if (isDesktopRuntime) {
  document.documentElement.dataset.runtime = 'desktop'
  if (/Macintosh|Mac OS X/i.test(navigator.userAgent)) document.documentElement.dataset.desktopPlatform = 'macos'
}

function reportRuntimeError(label: string, error: unknown) {
  console.error(`[runtime] ${label}`, error)
}

function clearLegacyRuntimeCaches() {
  if (!('caches' in window)) return
  caches.keys()
    .then((keys) => Promise.all(keys
      .filter((key) => key.startsWith('random-token-studio-'))
      .filter((key) => key !== CURRENT_RUNTIME_CACHE)
      .map((key) => caches.delete(key))))
    .catch((error) => reportRuntimeError('cache-cleanup', error))
}

window.addEventListener('error', (event) => {
  if (event instanceof ErrorEvent) {
    reportRuntimeError('window-error', event.error ?? event.message)
    trackProductEvent('client_error', { errorKind: 'window' })
  }
})

window.addEventListener('unhandledrejection', (event) => {
  reportRuntimeError('unhandled-rejection', event.reason)
  trackProductEvent('client_error', { errorKind: 'unhandled_rejection' })
})

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application render error', error, info)
    trackProductEvent('client_error', { errorKind: 'render' })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="app-error-fallback" role="alert">
        <section className="app-error-card">
          <strong>页面遇到异常</strong>
          <span>
            当前操作没有继续渲染成功，请刷新页面后重试。若问题重复出现，请带上最近操作路径排查。
          </span>
          <NativeButton
            className="native-action-button primary"
            type="button"
            onClick={
              () => window.location.reload()}
          >
            刷新页面
          </NativeButton>
        </section>
      </main>
    )
  }
}

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('应用根节点不存在')

clearLegacyRuntimeCaches()

const performanceReportUrl = import.meta.env.VITE_PERFORMANCE_REPORT_URL?.trim()
if (import.meta.env.DEV || performanceReportUrl) {
  void import('./performanceMonitoring').then(({ startPerformanceMonitoring }) => {
    startPerformanceMonitoring({
      endpoint: performanceReportUrl,
      release: import.meta.env.VITE_APP_RELEASE?.trim(),
      sampleRate: import.meta.env.DEV
        ? 1
        : import.meta.env.VITE_PERFORMANCE_SAMPLE_RATE,
    })
  }).catch(() => undefined)
}

createRoot(rootElement).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
)

if ('serviceWorker' in navigator && window.isSecureContext) {
  if (isDesktopRuntime) {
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
      const workerUrl = new URL('sw.js', baseUrl)
      workerUrl.searchParams.set('build', import.meta.env.VITE_APP_BUILD_ID)
      workerUrl.searchParams.set('snapshots', import.meta.env.VITE_OFFLINE_SNAPSHOT_LIMIT ?? '120')
      navigator.serviceWorker
        .register(workerUrl.toString(), {
          scope: baseUrl.pathname,
          updateViaCache: 'none',
        })
        .then((registration) => registration.update())
        .catch(() => undefined)
    })
  }
}
