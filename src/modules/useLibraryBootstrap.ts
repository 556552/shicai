import { useCallback, useEffect, useRef, useState } from 'react'
import { isBrowserRuntime } from '../backend'
import { errorMessage } from './appSupport'
import { loadWithLibraryBootstrap } from './libraryReadiness'

// 中文注释：素材库冷启动的 React 接线。把退避重试、取消标记与错误态从 App.tsx 抽出为领域 hook，
// 让入口只声明"未就绪 → 自动重试 → 耗尽才报错"的意图；具体退避行为由 libraryReadiness 纯函数承载，
// 本 hook 只负责与 React 生命周期（挂载触发、卸载取消、错误态）对接。
export type UseLibraryBootstrapOptions<T> = {
  accessUnlocked: boolean
  hasData: boolean
  load: (signal: AbortSignal) => Promise<T>
  applyData: (data: T) => void
}

export function useLibraryBootstrap<T>({ accessUnlocked, hasData, load, applyData }: UseLibraryBootstrapOptions<T>) {
  const [libraryBootstrapError, setLibraryBootstrapError] = useState<string | null>(null)
  const bootstrapRequest = useRef<AbortController | null>(null)
  const bootstrapLibrary = useCallback(() => {
    bootstrapRequest.current?.abort()
    const controller = new AbortController()
    bootstrapRequest.current = controller
    setLibraryBootstrapError(null)
    // Web 请求层已经按错误类型重试，首屏再套一层会把 3 次请求放大成 18 次。
    void loadWithLibraryBootstrap(() => load(controller.signal), {
      maxAttempts: isBrowserRuntime() ? 1 : undefined,
      isCancelled: () => controller.signal.aborted,
    })
      .then((result) => {
        if (controller.signal.aborted) return
        if (result.ok) applyData(result.data)
        else setLibraryBootstrapError(errorMessage(result.error))
      })
  }, [load, applyData])
  useEffect(() => {
    if (!accessUnlocked || hasData) return
    const timer = window.setTimeout(() => bootstrapLibrary(), 0)
    return () => { window.clearTimeout(timer); bootstrapRequest.current?.abort() }
  }, [accessUnlocked, hasData, bootstrapLibrary])
  return { libraryBootstrapError, bootstrapLibrary }
}
