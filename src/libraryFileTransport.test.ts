import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchBackendResource, fetchLibraryFileResource } from './libraryFileTransport'

const guard = vi.hoisted(() => ({ assertActive: vi.fn(), rejectAccess: vi.fn() }))
vi.mock('./backend', () => ({
  BackendResponseError: class extends Error {}, isTauriRuntime: () => false, openLibraryFileDownload: vi.fn(),
  libraryFileRequestContext: () => Promise.resolve({ apiBase: 'https://service.example.test/work', assertActive: guard.assertActive, headers: { 'x-access-token': 'fixture-resource-token' }, rejectAccess: guard.rejectAccess }),
}))
beforeEach(() => { guard.assertActive.mockReset(); guard.rejectAccess.mockReset(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('resource'))) })
afterEach(() => vi.unstubAllGlobals())

describe('授权资源传输', () => {
  it('助手复用身份头、Cookie和作用域，并禁止凭据重定向', async () => {
    const controller = new AbortController()
    await fetchBackendResource('https://service.example.test/work/api/clipboard-helper/release', controller.signal)
    expect(fetch).toHaveBeenCalledWith(new URL('https://service.example.test/work/api/clipboard-helper/release'), {
      headers: { 'x-access-token': 'fixture-resource-token' }, credentials: 'include', signal: controller.signal, redirect: 'error',
    })
  })
  it('API 根路径保留部署路径前缀，绝对同服务地址不重复前缀', async () => {
    await fetchBackendResource('/api/clipboard-helper/release')
    expect(fetch).toHaveBeenLastCalledWith(new URL('https://service.example.test/work/api/clipboard-helper/release'), expect.anything())
  })
  it('取消停滞的错误响应会停止读取并释放流', async () => {
    let body!: ReadableStreamDefaultController<Uint8Array>
    const cancel = vi.fn()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ start(controller) { body = controller }, cancel }), { status: 503 }))
    const controller = new AbortController()
    const result = fetchBackendResource('https://service.example.test/work/api/clipboard-helper/download', controller.signal).then(() => 'done', (error: Error) => error.name)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    controller.abort()
    try {
      await expect(Promise.race([result, new Promise((resolve) => setTimeout(() => resolve('still-pending'), 30))])).resolves.toBe('AbortError')
      expect(cancel).toHaveBeenCalledOnce()
    } finally { if (!cancel.mock.calls.length) body.close(); await result }
  })
  it('文件入口继续只接受文件路径，通用资源也不能请求外部或非 API 路径', async () => {
    for (const path of ['https://external.example.test/work/api/clipboard-helper/download', 'https://service.example.test/work/uploads/helper.zip', 'https://user:secret@service.example.test/work/api/clipboard-helper/download', '/api/../secrets', '//external.example.test/work/api/clipboard-helper/download']) await expect(fetchBackendResource(path)).rejects.toThrow(/当前数据服务/)
    await expect(fetchLibraryFileResource('https://service.example.test/work/api/clipboard-helper/download')).rejects.toThrow(/当前数据服务/)
    expect(fetch).not.toHaveBeenCalled()
    await fetchLibraryFileResource('https://service.example.test/work/api/library-files/123/original')
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('身份租约在响应头到达前失效时取消响应体，已取消请求不再发送', async () => {
    const cancel = vi.fn()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ cancel })))
    guard.assertActive.mockImplementationOnce(() => undefined).mockImplementationOnce(() => { throw new DOMException('工作区已切换', 'AbortError') })
    await expect(fetchBackendResource('/api/clipboard-helper/download')).rejects.toMatchObject({ name: 'AbortError' })
    expect(cancel).toHaveBeenCalledOnce()
    vi.mocked(fetch).mockClear()
    const controller = new AbortController(); controller.abort()
    await expect(fetchBackendResource('/api/clipboard-helper/download', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).not.toHaveBeenCalled()
  })
  it('失败响应也限制实际错误页大小，超额后取消读取', async () => {
    const cancel = vi.fn()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(new Uint8Array(40 * 1024)) }, cancel }), { status: 503 }))
    await expect(fetchBackendResource('https://service.example.test/work/api/clipboard-helper/download')).rejects.toThrow('文件请求失败')
    expect(cancel).toHaveBeenCalledOnce()
  })
})