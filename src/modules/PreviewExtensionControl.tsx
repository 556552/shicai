import { Keyboard, Pause, Play, Unplug } from 'lucide-react'
import { useEffect, type RefObject } from 'react'
import { createPortal } from 'react-dom'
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
  menuSlot?: HTMLElement | null
  alignmentRef: RefObject<HTMLElement | null>
}

/** 收起面板继续保持当前预览绑定；用户在扩展中一次确认即可连接并启用。 */
export function PreviewExtensionControl({ store, count, visibleLimit, onLoadMore, open, onOpenChange, alignmentRef, menuSlot }: Props) {
  const { state, pause, resume, disconnect } = usePreviewExtensionControl({ store, count })
  const lastChangedIndex = store.getSnapshot().lastChangedIndex
  useEffect(() => {
    if (lastChangedIndex < 0) return
    if (lastChangedIndex >= visibleLimit) { onLoadMore(); return }
    // 连续推进只在下一帧带出最新项；取消过期滚动，不切换焦点或丢弃标记。
    const frame = requestAnimationFrame(() => {
      alignmentRef.current?.closest('.result-fullscreen')?.querySelector(`[data-result-mark-index="${lastChangedIndex}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [lastChangedIndex, visibleLimit, onLoadMore, alignmentRef])
  const label = state.connected ? state.paused ? '已暂停' : '已连接' : '未连接'
  // 只移动未连接时的入口。关闭菜单不卸载扩展会话，连接后暂停入口常驻工具栏。
  const inMenu = menuSlot !== undefined && !state.connected
  useEffect(() => {
    if (inMenu && !menuSlot && open) onOpenChange(false)
  }, [inMenu, menuSlot, open, onOpenChange])
  const control = <span className="preview-extension-anchor" data-extension-active={state.connected} data-dialog-escape={open ? 'local' : undefined} onKeyDown={(event) => {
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
        </> : <p>安装扩展后，在浏览器工具栏点击扩展，再选择“一键连接并启用”。</p>}
        <dl className="preview-extension-shortcuts"><dt>推进下一条</dt><dd>以扩展中的实际绑定为准</dd><dt>初始撤销键</dt><dd><kbd>Ctrl ⇧ 2</kbd></dd><dt>初始暂停 / 继续键</dt><dd><kbd>Ctrl ⇧ 0</kbd></dd></dl>
        <small>Mac 使用 ⌘ 替代 Ctrl。扩展不接管普通数字键；本页处于前台时仍可按 1 标记。跨应用使用需浏览器保持运行，并在浏览器扩展快捷键设置中启用“全局”（若支持）。</small>
        <small>暂停或断开只停止预览控制；如需释放组合键给其他应用，请在浏览器扩展设置中取消绑定或停用扩展。</small>
        <details><summary>下载与安装浏览器扩展</summary><BrowserExtensionDownload showInstructions /></details>
      </section>
    </NativePopover>
  </span>
  if (!inMenu) return control
  return menuSlot ? createPortal(control, menuSlot) : null
}