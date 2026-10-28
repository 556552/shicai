import { describe, expect, it } from 'vitest'
import { splitResultDocument } from './resultDocumentContent'

describe('continuous result content', () => {
  it('does not repeat a single line as both title and body', () => {
    expect(splitResultDocument('单行内容', '单行内容', false)).toEqual({ heading: '单行内容', body: '' })
    expect(splitResultDocument('单行内容', '单行内容', true)).toEqual({ heading: '单行内容', body: '' })
  })
  it('preserves Markdown headings for the Markdown renderer and source view', () => {
    const text = '# 标题\n正文'
    expect(splitResultDocument(text, '标题', false)).toEqual({ heading: undefined, body: text })
    expect(splitResultDocument(text, '标题', true)).toEqual({ heading: '# 标题', body: '正文' })
  })
  it('removes only a complete title line and preserves body text', () => {
    expect(splitResultDocument('标题\r\n\r\n正文\r\n第二行', '标题', false)).toEqual({ heading: '标题', body: '正文\r\n第二行' })
    expect(splitResultDocument('标题的一部分', '标题', false).body).toBe('标题的一部分')
    expect(splitResultDocument('', '', true)).toEqual({ heading: '', body: '' })
  })
})