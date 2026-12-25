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
  useEffect(() => () => {
    request.current?.abort()
    request.current = null
  }, [])
  const download = async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true); setError(''); setNotice('')
    const timeout = window.setTimeout(() => controller.abort(), 30_000)
    try {
      const blob = await downloadPreviewExtension(controller.signal)
      if (!controller.signal.aborted) {
        downloadClipboardBlob(blob, 'ShicaiPreviewExtension.zip')
        setNotice('已下载，请解压后在浏览器扩展管理页加载文件夹。')
      }
    } catch (failure) {
      if (request.current === controller) setError(controller.signal.aborted ? '下载超时，请检查网络后重试' : failure instanceof Error ? failure.message : '下载失败，请重试')
    } finally {
      window.clearTimeout(timeout)
      if (request.current === controller) { request.current = null; setBusy(false) }
    }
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
        <li>打开本系统的结果全屏预览，点击浏览器工具栏中的本系统扩展，选择“一键连接并启用”，无需再点击启用。</li>
        <li>打开 <code>chrome://extensions/shortcuts</code>（Edge 使用 <code>edge://extensions/shortcuts</code>），首次确认三个快捷键已分配，作用范围为“全局”。可自选组合键，后续无需重复设置。</li>
      </ol>
      <p>初始快捷键：Ctrl+Shift+1 推进、Ctrl+Shift+2 撤销、Ctrl+Shift+0 暂停／继续；Mac 使用 ⌘ 替代 Ctrl。修改后以扩展面板显示的实际按键为准。</p>
      <p>普通数字键不作全局拦截。扩展只控制明确连接的预览；刷新或关闭预览后请重新连接。手机浏览器、Safari 与 ChromeOS 全局控制不在本扩展支持范围内。</p>
      <small>更新已有扩展时，用新版文件替换原安装文件夹的内容，在扩展管理页点击“重新加载”，刷新网站页面后再连接预览。当前为解压安装版，尚未上架扩展商店。</small>
    </> : null}
  </div>
}