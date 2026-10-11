import { afterEach, describe, expect, it, vi } from 'vitest'
import { capturePastedClipboard, ensureCapturedImages, readCurrentClipboard } from './clipboardCapture'
import { sourceArtifactCanonicalText, sourceArtifactOriginalText } from '../sourceArtifact'
import * as richClipboard from '../richClipboard'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks() })

function pasted(plain: string, html = '', files: File[] = []) {
  return { types: ['text/plain', 'text/html'], files, items: [], getData: (type: string) => type === 'text/plain' ? plain : type === 'text/html' ? html : '' } as unknown as DataTransfer
}

describe('clipboard capture', () => {
  it('retains original HTML and text separately from its current Markdown body', async () => {
    const plain = '# 标题\n\n**重点**\n\n```python\nprice * quantity\n\n\n```'
    const html = '<h1>标题</h1><p><strong>重点</strong></p>'
    const result = await capturePastedClipboard(pasted(plain, html), { inlineRemoteImages: false })
    expect(result?.title).toBe('标题')
    expect(result?.originalText).toBe(plain)
    expect(result?.text).toContain('**重点**')
    expect(result?.text).toContain('price * quantity\n\n\n')
    expect(sourceArtifactOriginalText(result?.sourceArtifact, 'text/html')).toBe(html)
    expect(sourceArtifactOriginalText(result?.sourceArtifact)).toBe(plain)
    expect(sourceArtifactCanonicalText(result?.sourceArtifact)).toBe(result?.text)
    expect(result?.sourceArtifact?.captureMode).toBe('paste-event')
  })

  it('uses the same content ID on repeat reads and reports pure-text fallback', async () => {
    const source = { read: vi.fn().mockRejectedValue(new Error('permission')), readText: vi.fn().mockResolvedValue('正文 **重点**') }
    const first = await readCurrentClipboard(source)
    const second = await readCurrentClipboard(source)
    expect(first?.id).toBe(second?.id)
    expect(first?.contentHash).toBe(first?.id)
    expect(first?.sourceArtifact?.captureMode).toBe('browser-read')
    expect(first?.warnings.join('')).toContain('纯文本')
  })

  it('preserves Markdown when clipboard.read supplies MIME blobs without a paste event', async () => {
    const plain = '# 标题\n\n**重点**'
    const html = '<h1>标题</h1><p><strong>重点</strong></p>'
    const source = { read: vi.fn().mockResolvedValue([{ types: ['text/plain', 'text/html'], getType: (type: string) => Promise.resolve(new Blob([type === 'text/plain' ? plain : html], { type })) }]), readText: vi.fn() }
    const result = await readCurrentClipboard(source)
    expect(result?.text).toContain('**重点**')
    expect(sourceArtifactOriginalText(result?.sourceArtifact, 'text/html')).toBe(html)
    expect(source.readText).not.toHaveBeenCalled()
    expect(result?.id).toBe((await capturePastedClipboard(pasted(plain, html)))?.id)
  })

  it('serializes real pasted image bytes and reports images skipped by its budget', async () => {
    vi.stubGlobal('FileReader', class {
      result = ''
      onload?: () => void
      readAsDataURL(blob: Blob) { void blob.arrayBuffer().then((bytes) => { this.result = `data:${blob.type};base64,${btoa(String.fromCharCode(...new Uint8Array(bytes)))}`; this.onload?.() }) }
    })
    const file = new File(['image-bytes'], 'copied.png', { type: 'image/png' })
    const result = await capturePastedClipboard(pasted('图片说明', '', [file]))
    expect(result?.images[0]).toEqual({ fileName: 'copied.png', mimeType: 'image/png', dataBase64: 'aW1hZ2UtYnl0ZXM=' })
    expect(JSON.parse(JSON.stringify(result)).images).toEqual(result?.images)
    const skipped = await capturePastedClipboard(pasted('仍然保留说明', '', [file]), { maxImageBytes: 2 })
    expect(skipped?.text).toBe('仍然保留说明')
    expect(skipped?.images).toHaveLength(0)
    expect(skipped?.warnings.join('')).toContain('容量限制')
  })

  it('returns null for empty content and rejects unreadable or oversized clipboard text', async () => {
    expect(await capturePastedClipboard(pasted(''))).toBeNull()
    await expect(capturePastedClipboard(pasted('too large'), { maxTextBytes: 2 })).rejects.toThrow('内容过大')
    await expect(readCurrentClipboard({ read: vi.fn().mockRejectedValue(new Error('denied')), readText: vi.fn().mockRejectedValue(new Error('denied')) })).rejects.toThrow('读取权限')
  })

  it('preserves a remote image link with a warning when materialization fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })))
    const text = '正文\n\n![图](https://example.com/image.png)'
    const result = await ensureCapturedImages(text)
    expect(result.text).toBe(text)
    expect(result.warnings.join('')).toContain('未能落地')
    const code = '`![示例](https://example.com/code.png)`'
    expect(await ensureCapturedImages(code)).toEqual({ text: code, warnings: [] })
  })


  it.each(['read', 'getType', 'readText', 'blobText'] as const)('bounds a never-settling %s within one reading budget', async (stage) => {
    vi.useFakeTimers()
    const pending = new Promise<never>(() => undefined)
    const source = { read: vi.fn().mockResolvedValue([{ types: ['text/plain'], getType: vi.fn().mockResolvedValue(new Blob(['正文'])) }]), readText: vi.fn().mockResolvedValue('后备正文') }
    if (stage === 'read') source.read.mockReturnValue(pending)
    if (stage === 'getType') source.read.mockResolvedValue([{ types: ['text/plain'], getType: vi.fn().mockReturnValue(pending) }])
    if (stage === 'readText') { source.read.mockResolvedValue([]); source.readText.mockReturnValue(pending) }
    if (stage === 'blobText') { const blob = new Blob(['正文']); vi.spyOn(blob, 'text').mockReturnValue(pending); source.read.mockResolvedValue([{ types: ['text/plain'], getType: vi.fn().mockResolvedValue(blob) }]) }
    let failure: unknown
    void readCurrentClipboard(source, { readTimeoutMs: 20 }).catch((error) => { failure = error })
    await vi.advanceTimersByTimeAsync(20)
    expect(failure).toMatchObject({ name: 'TimeoutError' })
    expect((failure as DOMException).message).toContain('超时')
    if (stage !== 'readText') expect(source.readText).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('shares the original budget with pure-text fallback instead of restarting the deadline', async () => {
    vi.useFakeTimers()
    const source = { read: vi.fn(() => new Promise<never>((_, reject) => setTimeout(() => reject(new Error('denied')), 8))), readText: vi.fn(() => new Promise<string>(() => undefined)) }
    let failure: unknown
    void readCurrentClipboard(source, { readTimeoutMs: 20 }).catch((error) => { failure = error })
    await vi.advanceTimersByTimeAsync(8)
    expect(source.readText).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(12)
    expect(failure).toMatchObject({ name: 'TimeoutError' })
  })

  it('ignores a delayed native read after its budget has expired', async () => {
    vi.useFakeTimers()
    let resolve!: (value: ClipboardItem[]) => void
    const getType = vi.fn().mockResolvedValue(new Blob(['迟到内容']))
    const source = { read: vi.fn(() => new Promise<ClipboardItem[]>((settle) => { resolve = settle })), readText: vi.fn() }
    let failure: unknown
    void readCurrentClipboard(source, { readTimeoutMs: 20 }).catch((error) => { failure = error })
    await vi.advanceTimersByTimeAsync(20)
    expect(failure).toMatchObject({ name: 'TimeoutError' })
    resolve([{ types: ['text/plain'], getType } as unknown as ClipboardItem])
    await vi.advanceTimersByTimeAsync(0)
    expect(getType).not.toHaveBeenCalled()
    expect(source.readText).not.toHaveBeenCalled()
  })

  it('cancels pending reads and does not request native access for an already cancelled operation', async () => {
    const controller = new AbortController()
    const source = { read: vi.fn(() => new Promise<ClipboardItem[]>(() => undefined)), readText: vi.fn() }
    const capture = readCurrentClipboard(source, { signal: controller.signal })
    controller.abort()
    await expect(capture).rejects.toMatchObject({ name: 'AbortError' })
    expect(source.read).toHaveBeenCalledOnce()
    await expect(readCurrentClipboard(source, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(source.read).toHaveBeenCalledOnce()
    expect(source.readText).not.toHaveBeenCalled()
  })


  it('applies the same deadline to pasted source conversion and ignores a late digest', async () => {
    vi.useFakeTimers()
    let finish!: (digest: ArrayBuffer) => void
    const digest = vi.fn().mockResolvedValue(new ArrayBuffer(32)).mockImplementationOnce(() => new Promise<ArrayBuffer>((resolve) => { finish = resolve }))
    const convert = vi.spyOn(richClipboard, 'richClipboardResultAsync')
    vi.stubGlobal('crypto', { subtle: { digest } })
    let failure: unknown
    void capturePastedClipboard(pasted('主动粘贴内容'), { readTimeoutMs: 20 }).catch((error) => { failure = error })
    await vi.advanceTimersByTimeAsync(20)
    expect(digest).toHaveBeenCalled()
    expect(failure).toMatchObject({ name: 'TimeoutError' })
    finish(new ArrayBuffer(32))
    await vi.advanceTimersByTimeAsync(0)
    expect(convert).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})