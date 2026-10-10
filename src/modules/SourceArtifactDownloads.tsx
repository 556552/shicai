import { Download } from 'lucide-react'
import { useState } from 'react'
import type { SourceArtifactDraft } from '../sourceArtifact'
import { NativeButton } from '../ui/native'
import { downloadClipboardBlob, sourceArtifactDownloadName, verifiedSourceArtifactBytes } from './sourceArtifactDownload'
import '../styles/apple-clipboard-helper.css'

export function SourceArtifactDownloads({ artifact }: { artifact: SourceArtifactDraft | undefined }) {
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState('')
  const parts = artifact?.parts.filter((part) => part.role !== 'canonical') ?? []
  if (!parts.length) return null
  return <details className="clipboard-source-downloads"><summary>下载原始格式（{parts.length} 项）</summary>
    <p className="clipboard-help">下载复制快照的原始字节；“转换副本”用于预览，原始 RTF 等仍完整保留。</p>
    {!globalThis.crypto?.subtle ? <p className="clipboard-help">当前浏览器仅校验编码与长度，无法在本机复核 SHA-256；请在安全连接中重试以完成完整校验。</p> : null}
    <div className="clipboard-source-parts">{parts.map((part, index) => <NativeButton key={`${index}:${part.sha256}`} className="native-action-button" disabled={busy !== null} busy={busy === index} onClick={async () => {
      setBusy(index); setError('')
      try { const bytes = await verifiedSourceArtifactBytes(part); downloadClipboardBlob(new Blob([Uint8Array.from(bytes)], { type: 'application/octet-stream' }), sourceArtifactDownloadName(part, index)) }
      catch (failure) { setError(failure instanceof Error ? failure.message : '原始内容下载未完成，请重试') }
      finally { setBusy(null) }
    }}><Download size={15} /><span>{part.mimeType} · {part.role === 'derived' ? '转换副本' : '原件'} · {Math.ceil(part.byteLength / 1024)} KB{part.itemIndex === undefined ? '' : ` · 第 ${part.itemIndex + 1} 项`}</span></NativeButton>)}</div>
    {error ? <p className="clipboard-warning" role="alert">{error}</p> : null}
  </details>
}