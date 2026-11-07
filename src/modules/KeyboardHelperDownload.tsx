import { useEffect, useRef, useState } from 'react'
import { backendResourceUrl } from '../backend'
import { NativeButton } from '../ui/native'
import type { ClipboardHelperReleaseStatus } from './clipboardCollectorTypes'
import { loadClipboardHelperRelease, verifiedClipboardHelperDownload } from './clipboardHelperDownload'
import { downloadClipboardBlob } from './sourceArtifactDownload'
import '../styles/apple-keyboard-helper-install.css'

const API_PREFIX = '/api/keyboard-helper'

/** 安装包仅在展开控制面板时读取；复用已有摘要校验和授权下载。 */
export function KeyboardHelperDownload({ showInstructions = false }: { showInstructions?: boolean }) {
  const [release, setRelease] = useState<ClipboardHelperReleaseStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    request.current = controller
    void loadClipboardHelperRelease(controller.signal, API_PREFIX).then((value) => {
      if (!controller.signal.aborted) setRelease(value)
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '暂时无法读取安装包')
    })
    return () => { request.current?.abort(); controller.abort() }
  }, [])
  const download = async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true); setError('')
    try {
      const latest = await loadClipboardHelperRelease(controller.signal, API_PREFIX)
      if (controller.signal.aborted) return
      setRelease(latest)
      if (!latest.available || !latest.release) throw new Error(latest.reason || '本站尚未发布键盘助手安装包')
      const server = new URL(backendResourceUrl('/'), window.location.href).href
      const blob = await verifiedClipboardHelperDownload(latest.release, server, controller.signal, API_PREFIX)
      if (!controller.signal.aborted) downloadClipboardBlob(blob, latest.release.fileName)
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '下载失败，请重试')
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  return <div className="keyboard-helper-install">
    <NativeButton variant="primary" busy={busy} onClick={download}>下载 macOS 键盘助手</NativeButton>
    <small>{release?.available && release.release
      ? `macOS ${release.release.minimumMacOS}+ · ${release.release.architectures.join(' / ')}${release.release.distribution === 'development' ? ' · 开发测试版，未公证' : ''}`
      : release?.reason || '首次使用需安装助手，并在系统设置中允许辅助功能与输入监控。'}</small>
    {error ? <p role="alert">{error}</p> : null}
    {showInstructions ? <>
      <p>在其他屏幕操作时，用同一把键盘推进本系统的预览结果。</p>
      <ol className="keyboard-helper-install-steps">
        <li>解压下载的安装包，将助手移至 Mac 的“应用程序”并打开。</li>
        <li>在系统设置中允许助手使用“辅助功能”和“输入监控”。</li>
        <li>打开本系统的结果全屏预览，点击“键盘助手”，生成并复制连接信息。</li>
        <li>在 Mac 助手中粘贴配对信息、连接预览，再点击“开启单键推进”。</li>
      </ol>
      <p>默认按 1 推进，⌘⇧2 撤销，⌘⇧0 暂停／继续。需要正常输入数字时先暂停。</p>
    </> : null}
  </div>
}