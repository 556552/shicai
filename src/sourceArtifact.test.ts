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
})
