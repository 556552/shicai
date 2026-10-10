import { sourceArtifactPartBytes, type SourceArtifactPart } from '../sourceArtifact'

/** 下载使用快照原始字节；可用时再次核对 SHA，不把 RTF/图片误转成文字。 */
export async function verifiedSourceArtifactBytes(part: SourceArtifactPart) {
  const bytes = sourceArtifactPartBytes(part)
  if (part.sha256 && globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', Uint8Array.from(bytes))
    const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    if (actual !== part.sha256.toLowerCase()) throw new Error('原始文件完整性校验失败，请保留记录并重新同步')
  }
  return bytes
}

export function sourceArtifactDownloadName(part: SourceArtifactPart, index: number) {
  const extension: Record<string, string> = { 'text/rtf': 'rtf', 'application/rtf': 'rtf', 'application/rtfd': 'rtfd',
    'text/html': 'html', 'text/plain': 'txt', 'text/markdown': 'md', 'image/png': 'png', 'image/jpeg': 'jpg',
    'image/tiff': 'tiff', 'image/heic': 'heic', 'image/webp': 'webp', 'image/gif': 'gif' }
  return `clipboard-${index + 1}${part.itemIndex === undefined ? '' : `-item-${part.itemIndex + 1}`}-${part.role}${part.encoding === 'utf-16le-code-units' ? '.utf16le' : ''}.${extension[part.mimeType] ?? 'bin'}`
}

export function downloadClipboardBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = name
  document.body.append(anchor); anchor.click(); anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}