import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchBackendResource, fetchLibraryFileResource } from './libraryFileTransport'

vi.mock('./backend', () => ({
  BackendResponseError: class extends Error {}, isTauriRuntime: () => false, openLibraryFileDownload: vi.fn(),
  libraryFileRequestContext: () => Promise.resolve({ apiBase: 'https://service.example.test/work', assertActive: vi.fn(), headers: { 'x-access-token': 'fixture-resource-token' }, rejectAccess: vi.fn() }),
}))
beforeEach(() => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('resource'))))
afterEach(() => vi.unstubAllGlobals())

describe('授权资源传输', () => {
  it('助手复用身份头、Cookie和作用域，并禁止凭据重定向', async () => {
    const controller = new AbortController()
    await fetchBackendResource('https://service.example.test/work/api/clipboard-helper/release', controller.signal)
    expect(fetch).toHaveBeenCalledWith(new URL('https://service.example.test/work/api/clipboard-helper/release'), {
      headers: { 'x-access-token': 'fixture-resource-token' }, credentials: 'include', signal: controller.signal, redirect: 'error',
    })
  })
  it('文件入口继续只接受文件路径，通用资源也不能请求外部或非 API 路径', async () => {
    for (const path of ['https://external.example.test/work/api/clipboard-helper/download', 'https://service.example.test/work/uploads/helper.zip', '/api/clipboard-helper/release']) await expect(fetchBackendResource(path)).rejects.toThrow(/当前数据服务/)
    await expect(fetchLibraryFileResource('https://service.example.test/work/api/clipboard-helper/download')).rejects.toThrow(/当前数据服务/)
    expect(fetch).not.toHaveBeenCalled()
    await fetchLibraryFileResource('https://service.example.test/work/api/library-files/123/original')
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('失败响应也限制实际错误页大小，超额后取消读取', async () => {
    const cancel = vi.fn()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(new Uint8Array(40 * 1024)) }, cancel }), { status: 503 }))
    await expect(fetchBackendResource('https://service.example.test/work/api/clipboard-helper/download')).rejects.toThrow('文件请求失败')
    expect(cancel).toHaveBeenCalledOnce()
  })
})