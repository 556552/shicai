import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import AccessGate from './AccessGate'
import { NativeButton } from './ui/NativeButton'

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
      .filter((key) => /^random-token-studio-(?!shell-|assets-|runtime-)/.test(key))
      .map((key) => caches.delete(key))))
    .catch((error) => reportRuntimeError('cache-cleanup', error))
}

function trackClientError(errorKind: string) {
  void import('./modules/backendHooks')
    .then(({ trackProductEvent }) => trackProductEvent('client_error', { errorKind }))
    .catch(() => undefined)
}

window.addEventListener('error', (event) => {
  if (event instanceof ErrorEvent) {
    reportRuntimeError('window-error', event.error ?? event.message)
    trackClientError('window')
  }
})

window.addEventListener('unhandledrejection', (event) => {
  reportRuntimeError('unhandled-rejection', event.reason)
  trackClientError('unhandled_rejection')
})

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application render error', error, info)
    trackClientError('render')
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
          <NativeButton className="app-error-button" type="button" onClick={() => window.location.reload()}>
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

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  const reloadKey = `random-token-studio-preload-reload:${import.meta.env.VITE_APP_BUILD_ID}`
  if (window.sessionStorage.getItem(reloadKey)) return
  window.sessionStorage.setItem(reloadKey, '1')
  window.location.reload()
})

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
      <AccessGate desktop={isDesktopRuntime} />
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
