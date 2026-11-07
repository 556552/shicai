import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchBackendResource, libraryFileRequestContext } from '../backend'
import { downloadPreviewExtension } from './previewExtensionDownload'

vi.mock('../backend', () => ({ fetchBackendResource: vi.fn(), libraryFileRequestContext: vi.fn() }))
const guard = vi.fn()
const zip = () => new Response(new Uint8Array([80, 75, 3, 4, 1]), { headers: { 'content-type': 'application/zip' } })
afterEach(() => vi.resetAllMocks())
const setup = () => {
  vi.mocked(libraryFileRequestContext).mockResolvedValue({ assertActive: guard } as unknown as Awaited<ReturnType<typeof libraryFileRequestContext>>)
  vi.mocked(fetchBackendResource).mockResolvedValue(zip())
  return new AbortController()
}

describe('browser extension download', () => {
  it('downloads the authorized ZIP from the extension endpoint', async () => {
    const controller = setup()
    expect(new Uint8Array(await (await downloadPreviewExtension(controller.signal)).arrayBuffer())).toEqual(new Uint8Array([80, 75, 3, 4, 1]))
    expect(fetchBackendResource).toHaveBeenCalledWith('/api/preview-extension/download', controller.signal)
    expect(guard).toHaveBeenCalled()
  })
  it('rejects HTML fallbacks, oversized metadata and invalid ZIP data', async () => {
    const controller = setup()
    for (const response of [new Response('<html>login</html>'), new Response('PK', { headers: { 'content-type': 'application/zip', 'content-length': '3000000' } }), new Response('invalid', { headers: { 'content-type': 'application/zip' } })]) {
      vi.mocked(fetchBackendResource).mockResolvedValueOnce(response)
      await expect(downloadPreviewExtension(controller.signal)).rejects.toThrow(/扩展安装包/)
    }
  })
  it('bounds actual streamed bytes even without a content length', async () => {
    const controller = setup()
    vi.mocked(fetchBackendResource).mockResolvedValueOnce(new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { 'content-type': 'application/zip' } }))
    await expect(downloadPreviewExtension(controller.signal)).rejects.toThrow(/大小限制/)
  })
  it('does not save bytes after cancellation or account changes', async () => {
    const controller = setup()
    controller.abort()
    await expect(downloadPreviewExtension(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    setup()
    guard.mockImplementation(() => { throw new Error('身份已变化') })
    await expect(downloadPreviewExtension(new AbortController().signal)).rejects.toThrow('身份已变化')
  })
})