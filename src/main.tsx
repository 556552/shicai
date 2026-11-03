import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import AccessGate from './AccessGate'
import './styles/apple-fonts.css'
import { NativeBoundaryButton } from './ui/NativeBoundaryControls'

const isDesktopRuntime = '__TAURI_INTERNALS__' in window
// 保留通用读取与默认值，但只内联入口实际使用的配置，不携带整个生产环境对象。
const runtimeEnvironment: Record<string, unknown> = {
  BASE_URL: import.meta.env.BASE_URL,
  DEV: import.meta.env.DEV,
  VITE_APP_BUILD_ID: import.meta.env.VITE_APP_BUILD_ID,
  VITE_APP_RELEASE: import.meta.env.VITE_APP_RELEASE,
  VITE_OFFLINE_SNAPSHOT_LIMIT: import.meta.env.VITE_OFFLINE_SNAPSHOT_LIMIT,
  VITE_OFFLINE_SNAPSHOT_MAX_BYTES: import.meta.env.VITE_OFFLINE_SNAPSHOT_MAX_BYTES,
  VITE_OFFLINE_SNAPSHOT_TOTAL_BYTES: import.meta.env.VITE_OFFLINE_SNAPSHOT_TOTAL_BYTES,
  VITE_PERFORMANCE_REPORT_URL: import.meta.env.VITE_PERFORMANCE_REPORT_URL,
  VITE_PERFORMANCE_SAMPLE_RATE: import.meta.env.VITE_PERFORMANCE_SAMPLE_RATE,
}

function runtimeString(name: string, fallback = '') {
  const value = runtimeEnvironment[name]
  return typeof value === 'string' ? value : fallback
}

const appBuildId = runtimeString('VITE_APP_BUILD_ID')
const basePath = runtimeString('BASE_URL', '/')
const offlineSnapshotLimit = runtimeString('VITE_OFFLINE_SNAPSHOT_LIMIT', '120')
const performanceRelease = runtimeString('VITE_APP_RELEASE').trim()
// 中文注释：Web 形态默认向同源端点低比例上报真实体验；桌面自定义协议没有同源 HTTP 端点，保持显式配置。
const performanceReportUrl = runtimeString(
  'VITE_PERFORMANCE_REPORT_URL',
  isDesktopRuntime ? '' : './api/performance_metrics',
).trim()
const performanceSampleRate = runtimeEnvironment.VITE_PERFORMANCE_SAMPLE_RATE
const developmentMode = runtimeEnvironment.DEV === true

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
          <NativeBoundaryButton className="app-error-button" type="button" onClick={() => window.location.reload()}>
            刷新页面
          </NativeBoundaryButton>
        </section>
      </main>
    )
  }
}

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('应用根节点不存在')

clearLegacyRuntimeCaches()

let preloadReload = false

window.addEventListener('vite:preloadError', (event) => {
  // 先让局部异步加载器识别同一个异常并保留草稿；未被处理的版本失配仍走原来的刷新恢复。
  window.setTimeout(() => {
    if (event.defaultPrevented) return
    const reloadKey = `random-token-studio-preload-reload:${appBuildId}`
    try {
      if (preloadReload || window.sessionStorage.getItem(reloadKey)) {
        event.preventDefault()
        return
      }
      window.sessionStorage.setItem(reloadKey, '1')
    } catch {
      // 隐私模式等会拒绝 sessionStorage；此时不压制错误，也不盲目刷新。
      return
    }
    event.preventDefault()
    preloadReload = true
    window.location.reload()
  }, 0)
})

if (developmentMode || performanceReportUrl) {
  void import('./performanceMonitoring').then(({ startPerformanceMonitoring }) => {
    startPerformanceMonitoring({
      endpoint: performanceReportUrl,
      release: performanceRelease,
      sampleRate: developmentMode
        ? 1
        : performanceSampleRate,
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
  // 开发服务器交给 Vite 热更新，避免离线缓存返回旧入口或旧组件。
  if (isDesktopRuntime || developmentMode) {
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
      const baseUrl = new URL(basePath, window.location.href)
      const workerUrl = new URL('sw.js', baseUrl)
      workerUrl.searchParams.set('build', appBuildId)
      workerUrl.searchParams.set('snapshots', offlineSnapshotLimit)
      workerUrl.searchParams.set('snapshotBytes', runtimeString('VITE_OFFLINE_SNAPSHOT_MAX_BYTES'))
      workerUrl.searchParams.set('snapshotTotalBytes', runtimeString('VITE_OFFLINE_SNAPSHOT_TOTAL_BYTES'))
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
