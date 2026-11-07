import { Keyboard, Pause, Unplug } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { backendResourceUrl } from '../backend'
import { NativeButton, NativePopover } from '../ui/native'
import type { ClipboardHelperReleaseStatus } from './clipboardCollectorTypes'
import { loadClipboardHelperRelease, verifiedClipboardHelperDownload } from './clipboardHelperDownload'
import type { createResultMarkStore } from './resultFullscreenMarking'
import { downloadClipboardBlob } from './sourceArtifactDownload'
import { usePreviewKeyboardControl } from './usePreviewKeyboardControl'
import '../styles/apple-preview-keyboard.css'

const API_PREFIX = '/api/keyboard-helper'

/** 安装包仅在展开控制面板时读取；复用已有摘要校验和授权下载。 */
function KeyboardHelperDownload() {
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
  return <div className="preview-keyboard-install">
    <NativeButton busy={busy} onClick={download}>下载 macOS 键盘助手</NativeButton>
    <small>{release?.available && release.release
      ? `macOS ${release.release.minimumMacOS}+ · ${release.release.architectures.join(' / ')}${release.release.distribution === 'development' ? ' · 开发测试版，未公证' : ''}`
      : release?.reason || '首次使用需安装助手，并在系统设置中允许辅助功能与输入监控。'}</small>
    {error ? <p role="alert">{error}</p> : null}
  </div>
}

type Props = {
  store: ReturnType<typeof createResultMarkStore>
  count: number
  previewId: string
  visibleLimit: number
  onLoadMore: () => void
  open: boolean
  onOpenChange: (open: boolean) => void
  alignmentRef: RefObject<HTMLElement | null>
}

/** 控制器始终挂载；收起弹层继续工作，标记进度只更新此组件和对应卡片。 */
export function PreviewKeyboardControl({ store, count, previewId, visibleLimit, onLoadMore, open, onOpenChange, alignmentRef }: Props) {
  const { state, pairing, start, stop, pause } = usePreviewKeyboardControl({ store, count, previewId })
  const [copyMessage, setCopyMessage] = useState('')
  const anchorRef = useRef<HTMLSpanElement>(null)
  const lastChangedIndex = store.getSnapshot().lastChangedIndex
  useEffect(() => {
    if (lastChangedIndex < 0) return
    if (lastChangedIndex >= visibleLimit) { onLoadMore(); return }
    // 跨屏推进也把当前项带入视野，不切换窗口焦点；按需加载已有分页。
    anchorRef.current?.closest('.result-fullscreen')?.querySelector(`[data-result-mark-index="${lastChangedIndex}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [lastChangedIndex, visibleLimit, onLoadMore])
  const active = state.phase === 'waiting' || state.phase === 'connected'
  const connected = state.phase === 'connected'
  const label = connected ? state.paused ? '已暂停' : '已配对' : state.phase === 'waiting' ? '等待配对' : state.phase === 'connecting' ? '正在连接' : '未连接'
  const packageValue = pairing ? JSON.stringify(pairing, null, 2) : ''
  const copy = async () => {
    try { await navigator.clipboard.writeText(packageValue); setCopyMessage('已复制，请在助手中粘贴连接信息。') }
    catch { setCopyMessage('请下载配对文件，在助手中导入。') }
  }
  return <span ref={anchorRef} className="preview-keyboard-anchor" data-keyboard-active={active} data-dialog-escape={open ? 'local' : undefined} onKeyDown={(event) => {
    if (event.key !== 'Escape' || !open) return
    event.preventDefault(); event.stopPropagation(); onOpenChange(false)
    event.currentTarget.querySelector<HTMLButtonElement>('button[aria-expanded]')?.focus()
  }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) onOpenChange(false) }}>
    <NativePopover open={open} alignmentRef={alignmentRef} placement="bottom-end" offset={16} aria-label="跨屏键盘助手" anchor={
      <NativeButton className="native-action-button" aria-label={`键盘助手：${label}`} aria-expanded={open} title={`跨屏键盘助手 · ${label}`} onClick={() => onOpenChange(!open)}>
        <Keyboard size={16} aria-hidden="true" /><span>键盘助手{active ? ` · ${label}` : ''}</span>
      </NativeButton>
    }>
      <section className="preview-keyboard-panel">
        <div className="preview-keyboard-heading"><strong>跨屏键盘助手</strong><span role="status">{label}</span></div>
        <p>在右屏操作其他软件时，用同一把键盘推进本页结果，鼠标无需移回左屏。</p>
        <div className="preview-keyboard-progress">已标记 <strong>{state.markedCount} / {count}</strong></div>
        <div className="preview-keyboard-actions">
          {active ? <>
            <NativeButton onClick={pause} disabled={state.paused}><Pause size={14} aria-hidden="true" />暂停控制</NativeButton>
            <NativeButton onClick={stop}><Unplug size={14} aria-hidden="true" />断开连接</NativeButton>
          </> : <NativeButton variant="primary" busy={state.phase === 'connecting'} onClick={() => { setCopyMessage(''); return start() }} disabled={count === 0}>连接键盘助手</NativeButton>}
        </div>
        {pairing && !connected ? <div className="preview-keyboard-pairing">
          <strong>将连接信息导入助手</strong>
          <p>复制后在助手设置点击“从剪贴板粘贴配对”，或下载配对文件后导入。连接成功后，在助手中点击“开启单键推进”。</p>
          <div className="preview-keyboard-actions"><NativeButton onClick={copy}>复制连接信息</NativeButton><NativeButton onClick={() => downloadClipboardBlob(new Blob([packageValue], { type: 'application/json' }), 'keyboard-helper-pairing.json')}>下载配对文件</NativeButton></div>
          <small>仅绑定当前预览；配对信息有效至 {new Date(pairing.expiresAt).toLocaleTimeString()}，请勿分享。</small>
          {copyMessage ? <p role="status">{copyMessage}</p> : null}
        </div> : null}
        {connected ? <p role="status">{state.paused ? '请在 Mac 助手中点击“开启单键推进”。' : '当前预览已配对。按键控制状态请查看 Mac 菜单栏助手；关闭预览可结束本次控制。'}</p> : null}
        {state.error ? <p role="alert">{state.error}</p> : null}
        <dl className="preview-keyboard-shortcuts"><dt>推进下一条</dt><dd><kbd>1</kbd></dd><dt>撤销上次标记</dt><dd><kbd>⌘ ⇧ 2</kbd></dd><dt>暂停 / 继续</dt><dd><kbd>⌘ ⇧ 0</kbd></dd></dl>
        <small>默认启用时拦截单键 1，右屏不会输入 1。需要正常输入时先暂停；推进键可在助手中调整。配对后仍需在助手中明确启用。</small>
        <details><summary>首次安装与权限</summary><KeyboardHelperDownload /><p>下载解压后，将助手移至“应用程序”并打开。允许所需权限后，导入本页配对信息。助手只发送推进、撤销和暂停指令。</p></details>
      </section>
    </NativePopover>
  </span>
}