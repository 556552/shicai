import { startTransition, useLayoutEffect, useRef, useState } from 'react'

/** 目标模块就绪后才切页；连点、取消和外部导航都会废弃旧请求。 */
export function useDeferredNavigation<Key>(currentKey: Key, load: (key: Key) => Promise<unknown>) {
  const requestVersion = useRef(0)
  const failedRequest = useRef<{ key: Key; commit: () => void; opener: HTMLElement | null } | null>(null)
  const [pendingKey, setPendingKey] = useState<Key | null>(null)
  const [failedKey, setFailedKey] = useState<Key | null>(null)
  const [sourceKey, setSourceKey] = useState(currentKey)

  if (sourceKey !== currentKey) {
    setSourceKey(currentKey)
    setPendingKey(null); setFailedKey(null)
  }
  // 外部导航提交时立即失效，不能等到绘制后才阻止旧模块完成回调。
  useLayoutEffect(() => () => { requestVersion.current += 1 }, [currentKey])

  function cancel() {
    requestVersion.current += 1
    failedRequest.current = null
    setPendingKey(null); setFailedKey(null)
  }

  function navigate(key: Key, commit: () => void, opener = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null) {
    cancel()
    if (key === currentKey) { commit(); return }
    const version = requestVersion.current
    setPendingKey(key)
    void load(key).then(() => {
      if (version !== requestVersion.current) return
      // 重试提示即将卸载，先把焦点还给原入口，让随后打开的弹层能正确归还焦点。
      if (opener?.isConnected) opener.focus({ preventScroll: true })
      // 复用已加载模块，提交期间仍允许用户输入；不提前卸载当前页面。
      startTransition(commit)
      setPendingKey(null)
    }, () => {
      if (version !== requestVersion.current) return
      failedRequest.current = { key, commit, opener }
      setPendingKey(null); setFailedKey(key)
    })
  }

  function retry() {
    const request = failedRequest.current
    if (request) navigate(request.key, request.commit, request.opener)
  }

  return { pendingKey, failedKey, navigate, cancel, retry }
}