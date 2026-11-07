import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchBackendResource } from '../backend'
import type { ClipboardHelperRelease } from './clipboardCollectorTypes'
import { CLIPBOARD_HELPER_MAX_DOWNLOAD_BYTES, loadClipboardHelperRelease, normalizedClipboardHelperServer, validateClipboardHelperReleaseStatus, verifiedClipboardHelperDownload } from './clipboardHelperDownload'

vi.mock('../backend', () => ({ fetchBackendResource: vi.fn(), backendResourceUrl: (path: string) => `https://materials.example.test/work${path}` }))
const bytes = new TextEncoder().encode('PK\u0003\u0004configured-helper-test')
const testCrypto = globalThis.crypto
const release = (): ClipboardHelperRelease => ({ protocolVersion: 1, version: '0.1.0', fileName: 'ShicaiClipboardHelper.zip', byteLength: bytes.byteLength,
  sha256: '28455226c093d4add74414b707f52c7d0221d13b23e0fb053b7f244b5d986de8', serverURL: 'https://materials.example.test/work', minimumMacOS: '13.0', architectures: ['arm64', 'x86_64'], distribution: 'development' })
beforeEach(() => { vi.stubGlobal('crypto', testCrypto); vi.mocked(fetchBackendResource).mockReset() })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('已配置助手下载边界', () => {
  it('规范化服务地址，同时拒绝外网 HTTP 与任何敏感参数', () => {
    expect(normalizedClipboardHelperServer(' HTTPS://Materials.Example.Test:443/work/ ')).toBe('https://materials.example.test/work')
    expect(normalizedClipboardHelperServer('http://[::1]:8080/')).toBe('http://[::1]:8080')
    for (const value of ['http://materials.example.test', 'https://user:secret@example.test', 'https://example.test?', 'https://example.test#token', 'file:///tmp/helper']) expect(normalizedClipboardHelperServer(value)).toBeNull()
  })
  it('缺包和无效发布元数据不会进入下载', () => {
    expect(validateClipboardHelperReleaseStatus({ available: false, reason: '尚未发布' })).toEqual({ available: false, reason: '尚未发布' })
    expect(validateClipboardHelperReleaseStatus({ available: true, release: { ...release(), minimumMacOS: '14.0', version: '0.2.0+build.1' } }).available).toBe(true)
    for (const patch of [{ protocolVersion: 2 }, { byteLength: CLIPBOARD_HELPER_MAX_DOWNLOAD_BYTES + 1 }, { fileName: '../helper.zip' }, { sha256: 'bad' }, { serverURL: 'http://external.test' }, { architectures: ['arm64', 'arm64'] }, { distribution: ['development'] }]) {
      expect(() => validateClipboardHelperReleaseStatus({ available: true, release: { ...release(), ...patch } })).toThrow(/发布信息/)
    }
  })
  it('读取同服务发布状态，完整校验 ZIP 后返回原始字节', async () => {
    vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(JSON.stringify({ available: true, release: release() })))
    await expect(loadClipboardHelperRelease()).resolves.toMatchObject({ available: true, release: { serverURL: 'https://materials.example.test/work' } })
    expect(fetchBackendResource).toHaveBeenCalledWith('https://materials.example.test/work/api/clipboard-helper/release', expect.any(AbortSignal))
    vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(bytes, { headers: { 'content-length': String(bytes.byteLength) } }))
    const blob = await verifiedClipboardHelperDownload(release(), 'https://materials.example.test/work/')
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes)
    expect(fetchBackendResource).toHaveBeenLastCalledWith('https://materials.example.test/work/api/clipboard-helper/download', expect.any(AbortSignal))
  })
  it('键盘助手复用安全下载并保持路由、单架构发布信息独立', async () => {
    const keyboard = { ...release(), fileName: 'ShicaiKeyboardHelper.zip', architectures: ['arm64'] as ('arm64' | 'x86_64')[] }
    vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(JSON.stringify({ available: true, release: keyboard })))
    await expect(loadClipboardHelperRelease(undefined, '/api/keyboard-helper')).resolves.toMatchObject({ release: { architectures: ['arm64'] } })
    expect(fetchBackendResource).toHaveBeenLastCalledWith('https://materials.example.test/work/api/keyboard-helper/release', expect.any(AbortSignal))
    vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(bytes))
    expect((await verifiedClipboardHelperDownload(keyboard, keyboard.serverURL, undefined, '/api/keyboard-helper')).size).toBe(bytes.byteLength)
    expect(fetchBackendResource).toHaveBeenLastCalledWith('https://materials.example.test/work/api/keyboard-helper/download', expect.any(AbortSignal))
  })
  it('透明解压的响应按实际 ZIP 字节和 SHA 校验，不误用压缩传输长度', async () => {
    for (const encoding of ['gzip', 'br', 'GZip, br']) {
      vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(bytes, { headers: { 'content-encoding': encoding, 'content-length': String(bytes.byteLength - 2) } }))
      const blob = await verifiedClipboardHelperDownload(release(), release().serverURL)
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes)
    }
  })
  it('异常编码、identity 长度和编码响应超额仍提前拒绝并取消流', async () => {
    const headers: Record<string, string>[] = [
      ...['', 'gzip,', 'gzip,,br', 'gzip; q=1', 'identity, gzip', 'gzip br'].map((encoding) => ({ 'content-encoding': encoding })),
      { 'content-encoding': 'identity', 'content-length': String(bytes.byteLength - 1) },
      { 'content-encoding': 'gzip', 'content-length': String(CLIPBOARD_HELPER_MAX_DOWNLOAD_BYTES + 1) },
      { 'content-encoding': 'gzip', 'content-length': 'invalid' },
    ]
    for (const header of headers) {
      const cancel = vi.fn()
      vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ cancel }), { headers: header }))
      await expect(verifiedClipboardHelperDownload(release(), release().serverURL)).rejects.toThrow(/编码无效|长度/)
      expect(cancel).toHaveBeenCalledOnce()
    }
    for (const body of [bytes.slice(1), new Uint8Array(bytes.byteLength)]) {
      vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(body, { headers: { 'content-encoding': 'gzip', 'content-length': '1' } }))
      await expect(verifiedClipboardHelperDownload(release(), release().serverURL)).rejects.toThrow(/不完整|完整性/)
    }
  })
  it('服务器不匹配或浏览器不能校验时不发起文件请求', async () => {
    await expect(verifiedClipboardHelperDownload(release(), 'https://another.example.test')).rejects.toThrow(/不一致/)
    vi.stubGlobal('crypto', {})
    await expect(verifiedClipboardHelperDownload(release(), release().serverURL)).rejects.toThrow(/HTTPS/)
    expect(fetchBackendResource).not.toHaveBeenCalled()
  })
  it('截断、篡改或欺骗长度都拒绝保存', async () => {
    for (const response of [new Response(bytes.slice(1)), new Response(new Uint8Array(bytes.byteLength)), new Response(bytes, { headers: { 'content-length': String(bytes.byteLength + 1) } })]) {
      vi.mocked(fetchBackendResource).mockResolvedValueOnce(response)
      await expect(verifiedClipboardHelperDownload(release(), release().serverURL)).rejects.toThrow(/不完整|完整性|长度/)
    }
  })
  it('没有长度头时仍逐块限制实际字节，并取消超额或用户取消的流', async () => {
    const cancel = vi.fn()
    vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(bytes) }, cancel })))
    await expect(verifiedClipboardHelperDownload(release(), release().serverURL)).rejects.toThrow(/已停止读取/)
    expect(cancel).toHaveBeenCalledOnce()
    const controller = new AbortController()
    const cancelled = vi.fn()
    vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ cancel: cancelled })))
    const download = verifiedClipboardHelperDownload(release(), release().serverURL, controller.signal)
    await vi.waitFor(() => expect(fetchBackendResource).toHaveBeenCalledTimes(2))
    controller.abort()
    await expect(download).rejects.toMatchObject({ name: 'AbortError' })
    expect(cancelled).toHaveBeenCalledOnce()
  })
  it('停滞的发布响应和下载响应会超时取消，允许重新操作', async () => {
    vi.useFakeTimers()
    for (const [timeout, action] of [[15000, () => loadClipboardHelperRelease()], [120000, () => verifiedClipboardHelperDownload(release(), release().serverURL)]] as const) {
      const cancel = vi.fn()
      vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ cancel })))
      const outcome = expect(action()).rejects.toThrow(/超时/)
      await vi.advanceTimersByTimeAsync(timeout)
      await outcome
      expect(cancel).toHaveBeenCalledOnce()
    }
  })
  it('已取消的操作不发起请求，传输不响应 abort 时也会释放超时租约', async () => {
    const controller = new AbortController(); controller.abort()
    await expect(loadClipboardHelperRelease(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchBackendResource).not.toHaveBeenCalled()
    vi.useFakeTimers()
    vi.mocked(fetchBackendResource).mockReturnValueOnce(new Promise(() => undefined))
    const result = expect(loadClipboardHelperRelease()).rejects.toThrow(/超时/)
    await vi.advanceTimersByTimeAsync(15000)
    await result
    expect(vi.getTimerCount()).toBe(0)
  })
  it('流取消回调停滞也不会拖住用户取消操作', async () => {
    const cancel = vi.fn(() => new Promise<void>(() => undefined))
    vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ cancel })))
    const controller = new AbortController()
    const result = verifiedClipboardHelperDownload(release(), release().serverURL, controller.signal)
    await vi.waitFor(() => expect(fetchBackendResource).toHaveBeenCalledOnce())
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(cancel).toHaveBeenCalledOnce()
  })
  it('发布信息响应也有独立容量上限', async () => {
    vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response('x'.repeat(40 * 1024)))
    await expect(loadClipboardHelperRelease()).rejects.toThrow(/容量限制/)
  })
})