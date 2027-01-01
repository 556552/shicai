import { afterEach, describe, expect, it, vi } from 'vitest'
import { capturePastedClipboard, ensureCapturedImages, readCurrentClipboard } from './clipboardCapture'
import { sourceArtifactCanonicalText, sourceArtifactOriginalText } from '../sourceArtifact'
import * as richClipboard from '../richClipboard'
import { addClipboardCapture, emptyClipboardState } from './clipboardState'
import { CLIPBOARD_IMAGE_NAME_LIMIT, CLIPBOARD_WARNING_LIMITS, validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks() })

function pasted(plain: string, html = '', files: File[] = []) {
  return { types: ['text/plain', 'text/html'], files, items: [], getData: (type: string) => type === 'text/plain' ? plain : type === 'text/html' ? html : '' } as unknown as DataTransfer
}

function readableImages() {
  vi.stubGlobal('FileReader', class {
    result = ''
    onload?: () => void
    readAsDataURL(blob: Blob) { void blob.arrayBuffer().then((bytes) => { this.result = `data:${blob.type};base64,${btoa(String.fromCharCode(...new Uint8Array(bytes)))}`; this.onload?.() }) }
  })
}

function nativeItem(plain = '', html = '') {
  return { types: ['text/plain', 'text/html'], getType: (type: string) => Promise.resolve(new Blob([type === 'text/plain' ? plain : html], { type })) } as unknown as ClipboardItem
}

describe('clipboard capture', () => {
  it('keeps plain text capture independent of the deferred HTML converter', async () => {
    const convert = vi.spyOn(richClipboard, 'richClipboardResultAsync')
    const plain = '# 标题\n\n正文\n\n```text\nA  B\n```'
    const capture = await capturePastedClipboard(pasted(plain), { inlineRemoteImages: false })
    expect(capture?.text).toBe(richClipboard.richClipboardResult(pasted(plain)).text)
    expect(convert).not.toHaveBeenCalled()
    await capturePastedClipboard(pasted(plain, '<b>正文</b>'), { inlineRemoteImages: false })
    expect(convert).toHaveBeenCalledOnce()
  })

  it('selects one readable image representation per item and falls back without dropping later items', async () => {
    readableImages()
    const source = { readText: vi.fn(), read: vi.fn().mockResolvedValue([
      { types: ['image/jpeg', 'image/png'], getType: (type: string) => Promise.resolve(new Blob([type], { type })) },
      { types: ['image/png', 'image/webp'], getType: (type: string) => type === 'image/png' ? Promise.reject(new Error('unreadable PNG')) : Promise.resolve(new Blob(['second'], { type })) },
    ]) }
    const result = await readCurrentClipboard(source, { inlineRemoteImages: false })
    expect(result?.images).toHaveLength(2)
    expect(result?.images.map((image) => image.mimeType)).toEqual(['image/png', 'image/webp'])
    expect(result?.warnings.join('')).toContain('image/png')
  })

  it('reports unresolved titled and reference images using the same Markdown parser', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })))
    for (const text of ['![图](https://example.test/a.png "图注")', '![图][id]\n\n[id]: https://example.test/a.png "图注"']) {
      expect((await ensureCapturedImages(text)).warnings.join('')).toContain('未能落地')
    }
  })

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
    expect(JSON.parse(JSON.stringify(result))).toHaveProperty('images', result?.images)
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

  it('keeps each mixed native clipboard item in order instead of choosing one MIME for the whole snapshot', async () => {
    const source = { read: vi.fn().mockResolvedValue([
      nativeItem('第一段纯文本'),
      nativeItem('', '<h2>第二段富文本</h2><p>第二段正文</p>'),
      nativeItem('## 第三段 Markdown\n\n**第三段重点**', '<p>第三段浏览器文字</p>'),
    ]), readText: vi.fn() }
    const result = await readCurrentClipboard(source, { inlineRemoteImages: false })
    expect(result?.text).toContain('第一段纯文本')
    expect(result?.text).toContain('## 第二段富文本')
    expect(result?.text).toContain('**第三段重点**')
    expect(result?.originalText).toContain('<h2>第二段富文本</h2>')
    expect(result?.originalText).toContain('第三段 Markdown')
    expect(result?.text.indexOf('第一段')).toBeLessThan(result!.text.indexOf('第二段'))
    expect(result?.text.indexOf('第二段')).toBeLessThan(result!.text.indexOf('第三段'))
    expect(sourceArtifactOriginalText(result?.sourceArtifact)).toContain('第三段 Markdown')
    expect(sourceArtifactOriginalText(result?.sourceArtifact, 'text/html')).toContain('第三段浏览器文字')
    expect(source.readText).not.toHaveBeenCalled()
  })

  it('retains successful native items before and after an inaccessible MIME list', async () => {
    const broken = { get types(): string[] { throw new Error('unavailable MIME list') }, getType: vi.fn() }
    const source = { read: vi.fn().mockResolvedValue([nativeItem('前一段'), broken, nativeItem('后一段')]), readText: vi.fn() }
    const result = await readCurrentClipboard(source)
    expect(result?.text).toBe('前一段\n\n后一段')
    expect(result?.warnings.join('')).toContain('未能读取')
    expect(source.readText).not.toHaveBeenCalled()
  })

  it('bounds aggregate native MIME bytes before reading another text blob and retains the earlier item', async () => {
    const extra = new Blob(['efgh'])
    const readExtra = vi.spyOn(extra, 'text')
    const source = { read: vi.fn().mockResolvedValue([
      nativeItem('abcd'),
      { types: ['text/plain'], getType: () => Promise.resolve(extra) },
    ]), readText: vi.fn() }
    const result = await readCurrentClipboard(source, { maxTextBytes: 6 })
    expect(result?.text).toBe('abcd')
    expect(result?.warnings.join('')).toContain('容量限制')
    expect(readExtra).not.toHaveBeenCalled()
    expect(source.readText).not.toHaveBeenCalled()
  })

  it('preserves text and later pasted images when MIME enumeration or one file item throws', async () => {
    readableImages()
    const file = new File(['image-bytes'], 'good.png', { type: 'image/png' })
    const data = { get types(): string[] { throw new Error('types unavailable') }, get files(): File[] { throw new Error('files unavailable') },
      items: [
        { kind: 'file', type: 'image/png', getAsFile: () => { throw new Error('first image unavailable') } },
        { kind: 'file', type: 'image/png', getAsFile: () => file },
      ], getData: (type: string) => type === 'text/plain' ? '有效正文' : '' } as unknown as DataTransfer
    const result = await capturePastedClipboard(data)
    expect(result?.text).toBe('有效正文')
    expect(result?.images).toHaveLength(1)
    expect(result?.images[0].fileName).toBe('good.png')
    expect(result?.warnings.join('')).toContain('未能读取')
  })

  it('retains text and images when rich HTML contains no readable content and another MIME is unavailable', async () => {
    readableImages()
    const source = { read: vi.fn().mockResolvedValue([{ types: ['text/html', 'text/plain', 'image/png', 'image/jpeg'], getType: (type: string) => {
      if (type === 'image/jpeg') return Promise.reject(new Error('unavailable image MIME'))
      return Promise.resolve(new Blob([type === 'text/html' ? '<script>ignored()</script>' : type === 'text/plain' ? '仍然保留正文' : 'image-bytes'], { type }))
    } }]), readText: vi.fn() }
    const result = await readCurrentClipboard(source)
    expect(result?.text).toBe('仍然保留正文')
    expect(result?.images).toHaveLength(1)
    expect(result?.warnings.join('')).not.toContain('image/jpeg')
  })

  it('treats a zero text capacity as disabled rather than unlimited', async () => {
    await expect(capturePastedClipboard(pasted('正文'), { maxTextBytes: 0 })).rejects.toThrow('内容过大')
  })

  it('does not read an already cancelled paste event', async () => {
    const controller = new AbortController()
    controller.abort()
    const data = pasted('正文')
    const getData = vi.spyOn(data, 'getData')
    await expect(capturePastedClipboard(data, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(getData).not.toHaveBeenCalled()
  })

  it('deduplicates by original image bytes even when their display encoding fails', async () => {
    vi.stubGlobal('FileReader', class { onerror?: () => void; readAsDataURL() { this.onerror?.() } })
    const firstFile = new File(['first-image'], 'same.png', { type: 'image/png' })
    const secondFile = new File(['other-image'], 'same.png', { type: 'image/png' })
    const first = await capturePastedClipboard(pasted('相同说明', '', [firstFile]))
    const second = await capturePastedClipboard(pasted('相同说明', '', [secondFile]))
    const repeat = await capturePastedClipboard(pasted('相同说明', '', [firstFile]))
    expect(first?.images).toHaveLength(0)
    expect(first?.warnings.join('')).toContain('读取失败')
    expect(first?.id).not.toBe(second?.id)
    expect(repeat?.id).toBe(first?.id)
  })


  it('keeps distinct original images in a restricted WebView without crypto or display encoding', async () => {
    vi.stubGlobal('crypto', undefined)
    vi.stubGlobal('FileReader', class { onerror?: () => void; readAsDataURL() { this.onerror?.() } })
    const firstFile = new File(['first-image'], 'same.png', { type: 'image/png', lastModified: 1 })
    const secondFile = new File(['other-image'], 'same.png', { type: 'image/png', lastModified: 1 })
    const first = await capturePastedClipboard(pasted('相同说明', '', [firstFile]))
    const second = await capturePastedClipboard(pasted('相同说明', '', [secondFile]))
    const repeat = await capturePastedClipboard(pasted('相同说明', '', [firstFile]))
    expect(first?.id).not.toBe(second?.id)
    expect(repeat?.id).toBe(first?.id)
  })


  it('stops acquiring native image MIME blobs after the accepted image count is full', async () => {
    readableImages()
    const getImage = () => Promise.resolve(new Blob(['image'], { type: 'image/png' }))
    const skippedImage = vi.fn(getImage)
    const source = { read: vi.fn().mockResolvedValue([
      { types: ['text/plain'], getType: () => Promise.resolve(new Blob(['说明'])) },
      { types: ['image/png'], getType: vi.fn(getImage) },
      { types: ['image/png'], getType: skippedImage },
    ]), readText: vi.fn() }
    const result = await readCurrentClipboard(source, { maxImages: 1 })
    expect(result?.images).toHaveLength(1)
    expect(result?.warnings.join('')).toContain('最多导入 1 张')
    expect(skippedImage).not.toHaveBeenCalled()
  })


  it('keeps warning-heavy captures within the shared protocol while retaining the valid text', async () => {
    const files = Array.from({ length: 35 }, (_, index) => new File(['unsupported'], `${'long'.repeat(40)}-${index}.tiff`, { type: 'image/tiff' }))
    const result = await capturePastedClipboard(pasted('保留有效正文', '', files))
    expect(result?.warnings.length).toBeLessThanOrEqual(CLIPBOARD_WARNING_LIMITS.count)
    expect(result?.warnings.every((warning) => warning.length <= CLIPBOARD_WARNING_LIMITS.length)).toBe(true)
    expect(result?.warnings.join('')).toContain('部分提示已简化')
    expect(() => validateClipboardState(addClipboardCapture(emptyClipboardState(), result!))).not.toThrow()
  })

  it.each(['f'.repeat(251) + '.png', '', '  '])('retains pasted image bytes with a protocol-safe name for %s', async (name) => {
    readableImages()
    const result = await capturePastedClipboard(pasted('图片正文', '', [new File(['image-bytes'], name, { type: 'image/png' })]))
    expect(result?.images[0].fileName).toMatch(/\.png$/)
    expect(result?.images[0].fileName.length).toBeLessThanOrEqual(CLIPBOARD_IMAGE_NAME_LIMIT)
    expect(result?.images[0].dataBase64).toBe('aW1hZ2UtYnl0ZXM=')
    expect(result?.warnings.join('')).toContain('安全名称')
    expect(() => validateClipboardState(addClipboardCapture(emptyClipboardState(), result!))).not.toThrow()
  })


  it('distinguishes reordered mixed native items while keeping single-item read and paste IDs compatible', async () => {
    const html = '<h2>富文本片段</h2><p>富文本正文</p>'
    const plain = '纯文本片段'
    const source = { read: vi.fn().mockResolvedValue([nativeItem('', html), nativeItem(plain)]), readText: vi.fn() }
    const first = await readCurrentClipboard(source, { inlineRemoteImages: false })
    source.read.mockResolvedValue([nativeItem(plain), nativeItem('', html)])
    const reordered = await readCurrentClipboard(source, { inlineRemoteImages: false })
    expect(first?.text).not.toBe(reordered?.text)
    expect(first?.id).not.toBe(reordered?.id)
    expect(addClipboardCapture(addClipboardCapture(emptyClipboardState(), first!), reordered!).records).toHaveLength(2)
    source.read.mockResolvedValue([nativeItem('', html), nativeItem(plain)])
    expect((await readCurrentClipboard(source, { inlineRemoteImages: false }))?.id).toBe(first?.id)
    source.read.mockResolvedValue([nativeItem(plain, html)])
    const single = await readCurrentClipboard(source, { inlineRemoteImages: false })
    expect(single?.id).toBe((await capturePastedClipboard(pasted(plain, html), { inlineRemoteImages: false }))?.id)
  })

})