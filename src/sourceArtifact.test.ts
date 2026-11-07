import { describe, expect, it } from 'vitest'
import {
  captureClipboardSourceArtifact,
  mergeSourceArtifacts,
  sourceArtifactCanonicalText,
  sourceArtifactOriginalText,
  withCanonicalSourceText,
} from './sourceArtifact'

describe('source artifact', () => {
  it('round-trips exact clipboard code units without normalizing whitespace or Unicode', async () => {
    const plain = '\uFEFF  第一行\r\n\t第二行\u00a0\u200b\n\n结尾  \u0000\ud800'
    const html = '<h1>标题</h1>\r\n<p>  正文&nbsp; </p>\n'
    const captured = await captureClipboardSourceArtifact({
      types: ['text/plain', 'text/html'],
      getData: (type) => type === 'text/plain' ? plain : type === 'text/html' ? html : '',
    })
    const artifact = withCanonicalSourceText(captured, plain)

    expect(sourceArtifactCanonicalText(artifact)).toBe(plain)
    expect(sourceArtifactOriginalText(artifact, 'text/plain')).toBe(plain)
    expect(sourceArtifactOriginalText(artifact, 'text/html')).toBe(html)
    expect(artifact?.parts.every((part) => part.byteLength === atob(part.dataBase64).length)).toBe(true)
  })

  it('snapshots every MIME before the paste event expires during asynchronous hashing', async () => {
    const values: Record<string, string> = { 'text/plain': '完整正文', 'text/html': '<p><strong>完整正文</strong></p>', 'text/rtf': '{\\rtf1 original}' }
    let active = true
    const pending = captureClipboardSourceArtifact({
      types: Object.keys(values),
      getData: (type) => active ? values[type] : '',
    })
    active = false
    const artifact = await pending
    for (const [type, value] of Object.entries(values)) expect(sourceArtifactOriginalText(artifact, type)).toBe(value)
    expect(artifact?.parts.map((part) => part.mimeType)).toEqual(Object.keys(values))
  })

  it('keeps every advertised string MIME representation', async () => {
    const artifact = await captureClipboardSourceArtifact({
      types: ['text/plain', 'text/html', 'text/rtf', 'Files'],
      getData: (type) => ({
        'text/plain': 'plain',
        'text/html': '<b>plain</b>',
        'text/rtf': '{\\rtf1 plain}',
      })[type] ?? '',
    })

    expect(artifact?.parts.map((part) => part.mimeType)).toEqual(['text/plain', 'text/html', 'text/rtf'])
  })

  it('keeps original MIME parts from repeated paste operations', async () => {
    const first = withCanonicalSourceText(await captureClipboardSourceArtifact({
      types: ['text/html'], getData: () => '<p>first</p>',
    }), 'first')
    const second = withCanonicalSourceText(await captureClipboardSourceArtifact({
      types: ['text/html'], getData: () => '<p>second</p>',
    }), 'first\nsecond')
    const merged = mergeSourceArtifacts(first, second!)

    expect(merged.parts.filter((part) => part.role === 'original')).toHaveLength(2)
    expect(sourceArtifactCanonicalText(merged)).toBe('first\nsecond')
  })

  it('does not read oversized files only to compute optional metadata hashes', async () => {
    let read = false
    const file = {
      arrayBuffer: () => {
        read = true
        return Promise.resolve(new ArrayBuffer(32))
      },
      lastModified: 1,
      name: 'large.png',
      size: 32,
      type: 'image/png',
    } as File

    const artifact = await captureClipboardSourceArtifact(null, [file], { maxFileHashBytes: 16 })

    expect(read).toBe(false)
    expect(artifact?.files[0]).toMatchObject({ byteLength: 32, sha256: '' })
  })

  it('bounds accumulated originals and omits duplicate canonical payloads above the configured budget', async () => {
    const first = await captureClipboardSourceArtifact({
      types: ['text/plain'], getData: () => 'first',
    })
    const second = await captureClipboardSourceArtifact({
      types: ['text/plain'], getData: () => 'second',
    })
    const withoutCanonical = withCanonicalSourceText(second, '正文过长', undefined, { maxCanonicalBytes: 4 })
    const merged = mergeSourceArtifacts(first, withoutCanonical!, { maxOriginalBytes: 12, maxParts: 1 })

    expect(withoutCanonical?.parts.some((part) => part.role === 'canonical')).toBe(false)
    expect(merged.parts).toHaveLength(1)
    expect(sourceArtifactOriginalText(merged)).toBe('second')
    expect(mergeSourceArtifacts(null, {
      ...second!,
      parts: [...first!.parts, ...second!.parts],
    }, { maxOriginalBytes: 12, maxParts: 1 }).parts).toHaveLength(1)
  })

  it('honors zero budgets and keeps the newest bounded file metadata', async () => {
    const first = await captureClipboardSourceArtifact(null, [
      new File(['a'], 'first.txt'),
      new File(['b'], 'second.txt'),
    ])
    const incoming = await captureClipboardSourceArtifact(null, [new File(['c'], 'latest.txt')])

    expect(withCanonicalSourceText(first, '正文', undefined, { maxFiles: 0, maxParts: 0 }))
      .toMatchObject({ files: [], parts: [] })
    expect(mergeSourceArtifacts(first, incoming!, { maxFiles: 2 }).files.map((file) => file.fileName))
      .toEqual(['second.txt', 'latest.txt'])
  })

  it('only reuses a hash for the same File object', async () => {
    const originalFile = new File(['a'], 'same.txt', { type: 'text/plain', lastModified: 1 })
    const original = await captureClipboardSourceArtifact(null, [originalFile])
    const unchanged = withCanonicalSourceText(original, '正文', [originalFile])
    const replaced = withCanonicalSourceText(original, '正文', [
      new File(['b'], 'same.txt', { type: 'text/plain', lastModified: 1 }),
    ])

    expect(original?.files[0].sha256).not.toBe('')
    expect(unchanged?.files[0].sha256).toBe(original?.files[0].sha256)
    expect(replaced?.files[0].sha256).toBe('')
  })
})
