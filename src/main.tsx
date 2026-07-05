import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './pdfRuntimeCompat'
import './index.css'
import App from './App.tsx'
import { NativeButton } from './ui/native'

// 中文注释：是什么：reportRuntimeError 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 reportRuntimeError 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function reportRuntimeError(label: string, error: unknown) {
  console.error(`[runtime] ${label}`, error)
}

function clearLegacyRuntimeCaches() {
  if (!('caches' in window)) return
  caches.keys()
    .then((keys) => Promise.all(keys
      .filter((key) => key.startsWith('random-token-studio-') && key !== 'random-token-studio-v7')
      .map((key) => caches.delete(key))))
    .catch((error) => reportRuntimeError('cache-cleanup', error))
}

// 中文注释：是什么：addEventListener 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addEventListener 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
window.addEventListener('error', (event) => {
  if (event instanceof ErrorEvent) reportRuntimeError('window-error', event.error ?? event.message)
})

// 中文注释：是什么：addEventListener 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addEventListener 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
window.addEventListener('unhandledrejection', (event) => {
  reportRuntimeError('unhandled-rejection', event.reason)
})

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null }

  // 中文注释：是什么：getDerivedStateFromError 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 getDerivedStateFromError 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  // 中文注释：是什么：componentDidCatch 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 componentDidCatch 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application render error', error, info)
  }

  // 中文注释：是什么：render 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 render 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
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
              /* 中文注释：是什么：callback 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 callback 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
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

createRoot(rootElement).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
)

if ('serviceWorker' in navigator) {
  if ('__TAURI_INTERNALS__' in window) {
    navigator.serviceWorker
      .getRegistrations()
      // 中文注释：是什么：then 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 then 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .then((registrations) => {
        // 中文注释：是什么：forEach 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 forEach 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        registrations.forEach((registration) => {
          void registration.unregister()
        })
      })
      // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .catch((error) => reportRuntimeError('service-worker-cleanup', error))
  } else {
    // 中文注释：是什么：addEventListener 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 addEventListener 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    window.addEventListener('load', () => {
      const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href)
      navigator.serviceWorker
        .register(new URL('sw.js', baseUrl).toString(), {
          scope: baseUrl.pathname,
          updateViaCache: 'none',
        })
        .then((registration) => registration.update())
        // 中文注释：是什么：catch 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 catch 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .catch(() => undefined)
    })
  }
}
