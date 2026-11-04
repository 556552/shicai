import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadLibraryFileResource, fetchBackendResource, fetchLibraryFileResource, uploadLibraryFile } from './libraryFileTransport'

const guard = vi.hoisted(() => ({ assertActive: vi.fn(), rejectAccess: vi.fn(), publishInvalidation: vi.fn() }))
vi.mock('./backend', () => ({
  BackendResponseError: class extends Error {}, isTauriRuntime: () => false, openLibraryFileDownload: vi.fn(),
  libraryFileRequestContext: () => Promise.resolve({ apiBase: 'https://service.example.test/work', assertActive: guard.assertActive, headers: { 'x-access-token': 'fixture-resource-token' }, rejectAccess: guard.rejectAccess, publishInvalidation: guard.publishInvalidation }),
}))
beforeEach(() => { guard.assertActive.mockReset(); guard.rejectAccess.mockReset(); guard.publishInvalidation.mockReset(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('resource'))) })
afterEach(() => vi.unstubAllGlobals())

describe('文件上传资源刷新', () => {
  it('上传成功保留文件结果并发布写响应，SSE断线时也能刷新目录容量', async () => {
    const result = { file: { id: 7 }, message: '已保存', response: { mode: 'invalidation', change: { command: 'upload_library_file', eventId: 1, resources: [{ name: 'materials', version: 1 }] } } }
    const request = {
      upload: {}, open: vi.fn(), setRequestHeader: vi.fn(), status: 200, responseText: JSON.stringify(result),
      onload: () => {}, send: () => queueMicrotask(() => request.onload()),
    }
    vi.stubGlobal('XMLHttpRequest', function () { return request })
    await expect(uploadLibraryFile(new File(['abc'], 'sample.txt'), { groupId: 1 })).resolves.toEqual(result)
    expect(request.setRequestHeader).toHaveBeenCalledWith('x-response-mode', 'invalidation')
    expect(guard.publishInvalidation).toHaveBeenCalledExactlyOnceWith(result)
  })
})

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

describe('带部署前缀的文件下载', () => {
  it('原件下载和预览共用服务前缀，拒绝凭据、外站和不带票据的地址', async () => {
    const link = { href: '', click: vi.fn(), remove: vi.fn() }
    vi.stubGlobal('document', { createElement: () => link, body: { append: vi.fn() } })
    for (const path of ['/api/library-files/7/original?ticket=sample', 'https://service.example.test/work/api/library-files/7/original?ticket=sample']) {
      await downloadLibraryFileResource(path, 'example.txt')
      expect(link.href).toBe('https://service.example.test/work/api/library-files/7/original?ticket=sample&download=1')
    }
    for (const path of ['https://outside.example.test/api/library-files/7?ticket=sample', 'https://user:secret@service.example.test/work/api/library-files/7?ticket=sample', '/api/library-files/7']) {
      await expect(downloadLibraryFileResource(path, 'example.txt')).rejects.toThrow()
    }
    expect(link.click).toHaveBeenCalledTimes(2)
  })
})