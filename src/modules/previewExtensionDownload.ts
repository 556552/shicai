import { fetchBackendResource, libraryFileRequestContext } from '../backend'

const MAX_EXTENSION_BYTES = 2 * 1024 * 1024

/** 小型扩展包只从当前授权服务下载；关闭弹窗、身份切换或超额响应均停止保存。 */
export async function downloadPreviewExtension(signal: AbortSignal) {
  const context = await libraryFileRequestContext(signal)
  const response = await fetchBackendResource('/api/preview-extension/download', signal)
  const size = response.headers.get('content-length')
  if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/zip')
    || size !== null && (!/^\d+$/.test(size) || Number(size) > MAX_EXTENSION_BYTES)) {
    void response.body?.cancel().catch(() => undefined)
    throw new Error('服务器未提供有效的扩展安装包，请更新服务端后重试')
  }
  const reader = response.body?.getReader()
  if (!reader) throw new Error('当前浏览器无法读取扩展安装包')
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let total = 0
  try {
    while (true) {
      signal.throwIfAborted(); context.assertActive()
      const { done, value } = await reader.read()
      signal.throwIfAborted(); context.assertActive()
      if (done) break
      total += value.byteLength
      if (total > MAX_EXTENSION_BYTES) throw new Error('扩展安装包超过大小限制，请联系管理员')
      chunks.push(new Uint8Array(value))
    }
    const blob = new Blob(chunks, { type: 'application/zip' })
    const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
    signal.throwIfAborted(); context.assertActive()
    if (signature.join(',') !== '80,75,3,4') throw new Error('扩展安装包格式不正确，未保存文件')
    return blob
  } finally { signal.removeEventListener('abort', cancel); await reader.cancel().catch(() => undefined); reader.releaseLock() }
}