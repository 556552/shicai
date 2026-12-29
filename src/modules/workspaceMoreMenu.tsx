import { Clipboard, MonitorDown, Quote, Search, Sun } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { NativeButton } from '../ui/native'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import panelAsset from '../assets/generator/panel-right.svg'
import commandAsset from '../assets/generator/command.svg'
import settingsAsset from '../assets/generator/settings.svg'
import moonAsset from '../assets/generator/moon.svg'
import bookAsset from '../assets/generator/book-open-text.svg'
import messageAsset from '../assets/generator/message-circle.svg'
import downloadAsset from '../assets/generator/download.svg'
import refreshAsset from '../assets/generator/refresh.svg'
import type { WorkspaceTopbarProps } from './workspaceTopbar'

type WorkspaceMoreMenuProps = Pick<WorkspaceTopbarProps, 'clipboard' | 'globalSearchOpen' | 'onOpenGlobalSearch' | 'module' | 'inspectorVisible' | 'onToggleInspector' | 'onOpenCommandPalette' | 'onOpenSystemSettings' | 'busy' | 'resolvedThemeMode' | 'onToggleThemeMode' | 'statusOk' | 'onOpenQuoteManager' | 'feedback' | 'quoteSpotlight' | 'browserMode' | 'onInstallPwa' | 'onRefreshData' | 'setMoreOpen'> & { children?: ReactNode; onOpenBrowserExtension: () => void }

/** 全局菜单按需加载；继续调用顶栏已有行为，图标资产不进入常驻首屏。 */
export function WorkspaceMoreMenu({ children, clipboard, globalSearchOpen, onOpenGlobalSearch, module, inspectorVisible, onToggleInspector, onOpenCommandPalette, onOpenSystemSettings, busy, resolvedThemeMode, onToggleThemeMode, statusOk, onOpenQuoteManager, feedback, quoteSpotlight, browserMode, onInstallPwa, onRefreshData, setMoreOpen, onOpenBrowserExtension }: WorkspaceMoreMenuProps) {
  const [secondary, setSecondary] = useState(false)
  const run = (action: () => unknown) => { setMoreOpen(false); return action() }
  const icon = (asset: string) => <NativeAssetIcon asset={asset} size={18} />
  const showTools = Boolean(children) || secondary
  const restoreQuote = quoteSpotlight.visibility === 'hidden' ? (
    <NativeButton className="topbar-more-action" onClick={() => run(() => quoteSpotlight.onVisibilityChange('auto'))}><Quote size={18} /><span>显示顶栏语录</span></NativeButton>
  ) : null
  return <div className={children ? 'topbar-more-menu topbar-entry-menu' : 'topbar-more-menu'}>
    {secondary ? <NativeButton className="topbar-more-action" onClick={() => setSecondary(false)}>返回更多操作</NativeButton> : null}
    {showTools ? <>
      <NativeButton className="topbar-more-action" aria-pressed={globalSearchOpen} onClick={() => run(onOpenGlobalSearch)}><Search size={18} /><span>{globalSearchOpen ? '关闭全局搜索' : '全局搜索'}</span></NativeButton>
      {clipboard ? <NativeButton className="topbar-more-action" onClick={() => run(clipboard.onOpen)}><Clipboard size={18} /><span>读取并保存剪贴板内容</span>{clipboard.pendingCount ? <small className="topbar-menu-badge">{clipboard.pendingCount > 99 ? '99+' : clipboard.pendingCount}</small> : null}</NativeButton> : null}
      {children}
    </> : null}
    {secondary ? restoreQuote : <>
      {module !== 'exam' && module !== 'bazi' ? <NativeButton className="topbar-more-action" aria-pressed={inspectorVisible} onClick={() => run(onToggleInspector)}>{icon(panelAsset)}<span>检查器</span></NativeButton> : null}
      <NativeButton className="topbar-more-action" onClick={() => run(onOpenCommandPalette)}>{icon(commandAsset)}<span>命令面板</span></NativeButton>
      <NativeButton className="topbar-more-action" onClick={() => run(onOpenSystemSettings)} disabled={busy}>{icon(settingsAsset)}<span>设置</span></NativeButton>
      <NativeButton className="topbar-more-action" aria-label={resolvedThemeMode === 'dark' ? '切换到浅色模式' : '切换到深色模式'} onClick={() => run(onToggleThemeMode)} disabled={!statusOk || busy}>{resolvedThemeMode === 'dark' ? <Sun size={18} /> : icon(moonAsset)}<span>{resolvedThemeMode === 'dark' ? '浅色模式' : '深色模式'}</span></NativeButton>
      <NativeButton className="topbar-more-action" onClick={() => run(onOpenQuoteManager)} disabled={!statusOk || busy}>{icon(bookAsset)}<span>语录管理</span></NativeButton>
      <NativeButton className="topbar-more-action" onClick={() => run(feedback.onOpen)} disabled={busy}>{icon(messageAsset)}<span>反馈中心</span>{feedback.pendingCount ? <small className="topbar-menu-badge">{feedback.pendingCount > 99 ? '99+' : feedback.pendingCount}</small> : null}</NativeButton>
      {children ? restoreQuote : null}
      <NativeButton className="topbar-more-action" onClick={() => run(onOpenBrowserExtension)}>{icon(downloadAsset)}<span>下载安装浏览器扩展</span></NativeButton>
      {browserMode ? <NativeButton className="topbar-more-action" onClick={() => run(onInstallPwa)}><MonitorDown size={18} /><span>安装应用</span></NativeButton> : null}
      <NativeButton className="topbar-more-action" onClick={() => run(onRefreshData)} disabled={busy}>{icon(refreshAsset)}<span>刷新</span></NativeButton>
      {children ? null : <NativeButton className="topbar-more-action" onClick={() => setSecondary(true)}><Search size={18} /><span>搜索与其他工具</span></NativeButton>}
    </>}
  </div>
}