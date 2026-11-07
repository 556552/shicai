import { useEffect, useRef, useState } from 'react'
import { NativeButton } from '../ui/native'
import { downloadPreviewExtension } from './previewExtensionDownload'
import { downloadClipboardBlob } from './sourceArtifactDownload'
import '../styles/apple-browser-extension-install.css'

/** 顶栏与预览共用安装说明；只有用户点击下载时才请求扩展包。 */
export function BrowserExtensionDownload({ showInstructions = false }: { showInstructions?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const download = async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true); setError(''); setNotice('')
    try {
      const blob = await downloadPreviewExtension(AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]))
      if (!controller.signal.aborted) {
        downloadClipboardBlob(blob, 'ShicaiPreviewExtension.zip')
        setNotice('已下载，请解压后在浏览器扩展管理页加载文件夹。')
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.name === 'TimeoutError' ? '下载超时，请检查网络后重试' : failure.message : '下载失败，请重试')
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  return <div className="browser-extension-install">
    <NativeButton variant="primary" busy={busy} onClick={download}>下载浏览器扩展</NativeButton>
    <small>支持桌面 Chrome / Edge。浏览器保持运行，用全局组合键控制已连接的预览。</small>
    {notice ? <p role="status">{notice}</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    {showInstructions ? <>
      <ol className="browser-extension-install-steps">
        <li>下载并解压 ZIP，保留整个扩展文件夹。</li>
        <li>在地址栏打开 <code>chrome://extensions</code>（Edge 使用 <code>edge://extensions</code>），开启“开发者模式”，点击“加载已解压的扩展程序”，选择包含 manifest.json 的文件夹。</li>
        <li>打开本系统的结果全屏预览，点击浏览器工具栏中的本系统扩展，选择“连接当前预览”，再启用控制。</li>
        <li>打开 <code>chrome://extensions/shortcuts</code>（Edge 使用 <code>edge://extensions/shortcuts</code>），确认三个快捷键已分配，作用范围为“全局”。冲突时可在此修改。</li>
      </ol>
      <p>Windows / Linux：Ctrl+Shift+1 推进、Ctrl+Shift+2 撤销、Ctrl+Shift+0 暂停／继续；Mac 使用 ⌘⇧1、⌘⇧2、⌘⇧0。</p>
      <p>普通数字键不作全局拦截。扩展只控制明确连接的预览；刷新或关闭预览后请重新连接。手机浏览器、Safari 与 ChromeOS 全局控制不在本扩展支持范围内。</p>
      <small>当前提供可加载的扩展 ZIP，尚未发布至浏览器扩展商店。</small>
    </> : null}
  </div>
}