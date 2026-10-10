import { afterEach, describe, expect, it, vi } from 'vitest'
import { capturePastedClipboard, ensureCapturedImages, readCurrentClipboard } from './clipboardCapture'
import { sourceArtifactCanonicalText, sourceArtifactOriginalText } from '../sourceArtifact'

afterEach(() => vi.unstubAllGlobals())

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
})