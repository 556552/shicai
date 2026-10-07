import { describe, expect, it } from 'vitest'
import { libraryTextReadable, libraryTextResourceUrl, readLibraryTextResponse } from './libraryFileReading'

describe('文件正文有界流读取', () => {
  it('实际流超限即取消，即使未声明 Content-Length', async () => {
    let cancelled = false
    let count = 0
    const response = new Response(new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(4)); count += 1 }, cancel() { cancelled = true } }))
    await expect(readLibraryTextResponse(response, 6)).rejects.toThrow('在线阅读预算')
    expect(cancelled).toBe(true)
    expect(count).toBeLessThanOrEqual(3)
  })
  it('超限 Content-Length 在读取前拒绝，允许明确字符集与 UTF16 BOM', async () => {
    await expect(readLibraryTextResponse(new Response('body', { headers: { 'content-length': '1000' } }), 4)).rejects.toThrow('在线阅读预算')
    expect(await readLibraryTextResponse(new Response(new Uint8Array([0xff, 0xfe, 0x2d, 0x4e])), 8)).toBe('中')
    expect(await readLibraryTextResponse(new Response(new Uint8Array([0xd6, 0xd0]), { headers: { 'content-type': 'text/plain; charset=gbk' } }), 8)).toBe('中')
  })
  it('失败状态不可读取，资源解码路径在 Tauri 仍保持当前服务相对路由', () => {
    expect(libraryTextReadable({ preview: { status: 'failed' } } as never, 8)).toBe(false)
    expect(libraryTextResourceUrl('/api/library-files/1/resources/2?ticket=reading')).toBe('/api/library-files/1/resources/2?ticket=reading&reading=text')
  })
})