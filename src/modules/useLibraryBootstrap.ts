import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from './appSupport'
import { loadWithLibraryBootstrap } from './libraryReadiness'

// 中文注释：素材库冷启动的 React 接线。把退避重试、取消标记与错误态从 App.tsx 抽出为领域 hook，
// 让入口只声明"未就绪 → 自动重试 → 耗尽才报错"的意图；具体退避行为由 libraryReadiness 纯函数承载，
// 本 hook 只负责与 React 生命周期（挂载触发、卸载取消、错误态）对接。
export type UseLibraryBootstrapOptions<T> = {
  accessUnlocked: boolean
  hasData: boolean
  load: () => Promise<T>
  applyData: (data: T) => void
}

export function useLibraryBootstrap<T>({ accessUnlocked, hasData, load, applyData }: UseLibraryBootstrapOptions<T>) {
  const [libraryBootstrapError, setLibraryBootstrapError] = useState<string | null>(null)
  const bootstrapCancelRef = useRef<(() => void) | null>(null)
  const bootstrapLibrary = useCallback(() => {
    bootstrapCancelRef.current?.()
    let cancelled = false
    bootstrapCancelRef.current = () => { cancelled = true }
    setLibraryBootstrapError(null)
    void loadWithLibraryBootstrap(load, { isCancelled: () => cancelled })
      .then((result) => {
        if (cancelled) return
        if (result.ok) applyData(result.data)
        else setLibraryBootstrapError(errorMessage(result.error))
      })
  }, [load, applyData])
  useEffect(() => {
    if (!accessUnlocked || hasData) return
    const timer = window.setTimeout(() => bootstrapLibrary(), 0)
    return () => { window.clearTimeout(timer); bootstrapCancelRef.current?.() }
  }, [accessUnlocked, hasData, bootstrapLibrary])
  return { libraryBootstrapError, bootstrapLibrary }
}
