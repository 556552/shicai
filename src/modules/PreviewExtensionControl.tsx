import { Keyboard, Pause, Play, Unplug } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'
import { NativeButton, NativePopover } from '../ui/native'
import { BrowserExtensionDownload } from './BrowserExtensionDownload'
import type { ResultMarkStore } from './resultFullscreenMarking'
import { usePreviewExtensionControl } from './usePreviewExtensionControl'
import '../styles/apple-preview-extension.css'

type Props = {
  store: ResultMarkStore
  count: number
  visibleLimit: number
  onLoadMore: () => void
  open: boolean
  onOpenChange: (open: boolean) => void
  alignmentRef: RefObject<HTMLElement | null>
}

/** 收起面板继续保持当前预览绑定；扩展连接后默认暂停，由用户明确启用。 */
export function PreviewExtensionControl({ store, count, visibleLimit, onLoadMore, open, onOpenChange, alignmentRef }: Props) {
  const { state, pause, resume, disconnect } = usePreviewExtensionControl({ store, count })
  const anchorRef = useRef<HTMLSpanElement>(null)
  const lastChangedIndex = store.getSnapshot().lastChangedIndex
  useEffect(() => {
    if (lastChangedIndex < 0) return
    if (lastChangedIndex >= visibleLimit) { onLoadMore(); return }
    // 后台推进同样带出当前项，不切换窗口焦点，并沿用已有分页加载。
    anchorRef.current?.closest('.result-fullscreen')?.querySelector(`[data-result-mark-index="${lastChangedIndex}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [lastChangedIndex, visibleLimit, onLoadMore])
  const label = state.connected ? state.paused ? '已暂停' : '已连接' : '未连接'
  return <span ref={anchorRef} className="preview-extension-anchor" data-extension-active={state.connected} data-dialog-escape={open ? 'local' : undefined} onKeyDown={(event) => {
    if (event.key !== 'Escape' || !open) return
    event.preventDefault(); event.stopPropagation(); onOpenChange(false)
    event.currentTarget.querySelector<HTMLButtonElement>('button[aria-expanded]')?.focus()
  }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) onOpenChange(false) }}>
    <NativePopover open={open} alignmentRef={alignmentRef} placement="bottom-end" offset={16} aria-label="浏览器扩展控制" anchor={
      <NativeButton className="native-action-button" aria-label={`浏览器扩展：${label}`} aria-expanded={open} title={`浏览器扩展 · ${label}`} onClick={() => onOpenChange(!open)}>
        <Keyboard size={16} aria-hidden="true" /><span>浏览器扩展{state.connected ? ` · ${label}` : ''}</span>
      </NativeButton>
    }>
      <section className="preview-extension-panel">
        <div className="preview-extension-heading"><strong>浏览器扩展控制</strong><span role="status">{label}</span></div>
        <p>用同一把键盘的组合快捷键推进当前预览，鼠标无需移回本页。</p>
        <div className="preview-extension-progress">已标记 <strong>{state.markedCount} / {count}</strong></div>
        {state.connected ? <>
          <div className="preview-extension-actions">
            {state.paused ? <NativeButton variant="primary" onClick={resume}><Play size={14} aria-hidden="true" />启用控制</NativeButton>
              : <NativeButton onClick={pause}><Pause size={14} aria-hidden="true" />暂停控制</NativeButton>}
            <NativeButton onClick={disconnect}><Unplug size={14} aria-hidden="true" />断开连接</NativeButton>
          </div>
          <p role="status">{state.paused ? '扩展已绑定本次预览，点击“启用控制”后使用快捷键。' : '关闭预览或生成新结果后，本次连接立即结束。'}</p>
        </> : <p>安装扩展后，在浏览器工具栏点击扩展，再选择“连接当前预览”。连接后默认暂停。</p>}
        <dl className="preview-extension-shortcuts"><dt>推进下一条</dt><dd><kbd>Ctrl ⇧ 1</kbd></dd><dt>撤销上次标记</dt><dd><kbd>Ctrl ⇧ 2</kbd></dd><dt>暂停 / 继续</dt><dd><kbd>Ctrl ⇧ 0</kbd></dd></dl>
        <small>Mac 使用 ⌘ 替代 Ctrl。扩展不接管普通数字键；本页处于前台时仍可按 1 标记。跨应用使用需浏览器保持运行，并在浏览器扩展快捷键设置中启用“全局”（若支持）。</small>
        <details><summary>下载与安装浏览器扩展</summary><BrowserExtensionDownload showInstructions /></details>
      </section>
    </NativePopover>
  </span>
}