import type { LibraryFileDetail } from '../libraryFileTypes'

export const LIBRARY_TEXT_BUDGET_ERROR = '正文超过在线阅读预算，请下载原文件或添加 PDF / HTML 查看快照'

/** 兼容旧服务缺省预算时也有上界；新服务的运行时配置始终优先。 */
export const DEFAULT_LIBRARY_TEXT_MAX_BYTES = 8 * 1024 * 1024
export function libraryTextMaxBytes(detail?: LibraryFileDetail | null, configured?: number) {
  return detail?.preview.textMaxBytes ?? configured ?? DEFAULT_LIBRARY_TEXT_MAX_BYTES
}
export function libraryTextReadable(detail: LibraryFileDetail, maxBytes: number) {
  const preview = detail.preview
  if (preview.status !== 'ready' || preview.textReadable === false) return false
  const resource = detail.resources.find((entry) => entry.relativePath === preview.resourcePath && entry.role === 'preview')
  return (resource?.fileSize ?? detail.file.fileSize) <= maxBytes || typeof detail.content === 'string'
}

/** 按字节限制流读取，不信任 Content-Length，也不把超限正文先转成整块 Blob。 */
export async function readLibraryTextResponse(response: Response, maxBytes: number, encoding = 'utf-8') {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) throw new Error('在线阅读预算无效')
  const declared = Number(response.headers.get('content-length') || 0)
  if (declared > maxBytes) { await response.body?.cancel(); throw new Error(LIBRARY_TEXT_BUDGET_ERROR) }
  const reader = response.body?.getReader()
  if (!reader) return ''
  const charset = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(response.headers.get('content-type') || '')?.[1] || encoding
  let decoder: TextDecoder | undefined
  let total = 0
  const parts: string[] = []
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) { await reader.cancel(); throw new Error(LIBRARY_TEXT_BUDGET_ERROR) }
      if (!decoder) {
        const bom = value[0] === 0xff && value[1] === 0xfe ? 'utf-16le' : value[0] === 0xfe && value[1] === 0xff ? 'utf-16be' : charset
        decoder = new TextDecoder(bom, { fatal: true })
      }
      parts.push(decoder.decode(value, { stream: true }))
    }
    if (decoder) parts.push(decoder.decode())
    return parts.join('')
  } catch (reason) {
    await reader.cancel().catch(() => {})
    if (reason instanceof TypeError) throw new Error('文档编码无法按当前阅读配置解码，请下载原件或添加查看快照', { cause: reason })
    throw reason
  } finally { reader.releaseLock() }
}

/** 服务端提供有界解码副本，原资源下载仍保留所有原始字节。 */
export function libraryTextResourceUrl(path: string) {
  const url = new URL(path, 'https://library.invalid')
  url.searchParams.set('reading', 'text')
  return path.startsWith('/') ? `${url.pathname}${url.search}${url.hash}` : url.href
}