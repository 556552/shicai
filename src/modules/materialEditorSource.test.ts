import type { ClipboardEvent } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureClipboardSourceArtifact, sourceArtifactCanonicalText, sourceArtifactOriginalText, withCanonicalSourceText, type SourceArtifactDraft } from '../sourceArtifact'
import type { MaterialDetail, MaterialSourceArtifact } from './appSupport'
import { createComplexMaterialEditorActions } from './createComplexMaterialEditorActions'

vi.mock('./appSupport', async (original) => ({
  ...await original<typeof import('./appSupport')>(),
  materialImagePayloads: () => Promise.resolve([]),
}))

async function originalSource(text: string): Promise<MaterialSourceArtifact> {
  const captured = await captureClipboardSourceArtifact({ types: ['text/plain', 'text/html'], getData: (type) => type === 'text/plain' ? text : `<p>${text}</p>` })
  return { ...withCanonicalSourceText(captured, text)!, integrityVerified: true, revision: 1, manifestSha256: 'verified', byteLength: 0, createdAt: '' }
}

function fixture(sourceArtifact: MaterialSourceArtifact, text = sourceArtifactCanonicalText(sourceArtifact)) {
  type Options = Parameters<typeof createComplexMaterialEditorActions>[0]
  let stored = { item: { id: 1, groupId: 1, itemType: 'mixed', title: '旧标题', value: text, enabled: true, weight: 1, revision: 1 }, assets: [], sourceArtifact } as unknown as MaterialDetail
  const textarea = { value: '', selectionStart: 0, selectionEnd: 0, focus: vi.fn(), setSelectionRange: vi.fn() } as unknown as HTMLTextAreaElement
  const getMaterialDetail = vi.fn(() => Promise.resolve(stored))
  const updateComplexItem = vi.fn((payload: Record<string, unknown>) => {
    // 模拟服务端保存后详情读取：最新快照由本次 payload 产生，不能借旧详情掩盖原件丢失。
    const nextSource = withCanonicalSourceText(payload.sourceArtifact as SourceArtifactDraft | undefined, String(payload.text))!
    stored = { ...stored, item: { ...stored.item, title: String(payload.title), value: String(payload.text), revision: stored.item.revision + 1 }, sourceArtifact: { ...nextSource, integrityVerified: true, revision: 2, manifestSha256: 'verified', byteLength: 0, createdAt: '' } }
    return Promise.resolve({ data: undefined, message: '已保存' })
  })
  const options = { backend: { getMaterialDetail, updateComplexItem }, config: { autoDeduplicate: false },
    persistence: { applyData: vi.fn(), runAction: async (action: () => Promise<void>) => { await action(); return true } },
    refs: { request: { current: { sequence: 0, controller: null } }, imageInput: { current: null }, textarea: { current: textarea } },
    state: { complexEditorItem: null, complexEditorAssets: [], complexEditorNewImages: [], complexEditorText: '', complexEditorTitle: '', complexEditorEnabled: true, complexEditorWeight: 1, complexEditorLoading: false, isDraggingEditorImages: false, customFields: {} }, setters: {},
  } as unknown as Options
  options.setters = new Proxy({}, { get: (_target, name: string) => {
    if (name === 'setNotice' || name === 'setUploadProgress') return vi.fn()
    return (value: unknown) => {
      const key = name.slice(3, 4).toLowerCase() + name.slice(4)
      const previous = (options.state as unknown as Record<string, unknown>)[key]
      const next = typeof value === 'function' ? (value as (state: unknown) => unknown)(previous) : value
      options.state = { ...options.state, [key]: next }
      if (key === 'complexEditorText') textarea.value = String(next)
    }
  } }) as Options['setters']
  const render = () => createComplexMaterialEditorActions(options).actions
  return { options, textarea, render, getMaterialDetail, updateComplexItem, stored: () => stored }
}

beforeEach(() => vi.stubGlobal('window', { requestAnimationFrame: (callback: FrameRequestCallback) => { callback(0); return 1 } }))
afterEach(() => vi.unstubAllGlobals())

describe('复杂素材编辑后来源完整性', () => {
  it('仅改标题保存并重新打开时保留原始HTML和纯文本快照', async () => {
    const source = await originalSource('原始正文')
    const editor = fixture(source)
    await editor.render().openComplexMaterialEditor(editor.stored().item)
    editor.options.state = { ...editor.options.state, complexEditorTitle: '新标题' }
    await editor.render().saveComplexMaterialEditor()
    await editor.render().openComplexMaterialEditor(editor.stored().item)
    expect(editor.options.state.complexEditorTitle).toBe('新标题')
    expect(sourceArtifactOriginalText(editor.stored().sourceArtifact, 'text/html')).toBe('<p>原始正文</p>')
    expect(sourceArtifactOriginalText(editor.stored().sourceArtifact, 'text/plain')).toBe('原始正文')
  })

  it('修改长正文后保存完整末尾，canonical同步更新且原始HTML不改写', async () => {
    const source = await originalSource('原始正文')
    const editor = fixture(source)
    await editor.render().openComplexMaterialEditor(editor.stored().item)
    const text = '# 长文\n\n' + '正文与公式 $x^2$\n'.repeat(12000) + '\n```ts\n  const end = "末尾"\n```\n'
    editor.textarea.value = text
    await editor.render().saveComplexMaterialEditor()
    await editor.render().openComplexMaterialEditor(editor.stored().item)
    expect(editor.options.state.complexEditorText).toBe(text)
    expect(sourceArtifactCanonicalText(editor.stored().sourceArtifact)).toBe(text)
    expect(sourceArtifactOriginalText(editor.stored().sourceArtifact, 'text/html')).toBe('<p>原始正文</p>')
  })

  it('编辑器追加AI富文本后保存新旧原件，并使用实际编辑后的正文', async () => {
    const source = await originalSource('原始正文')
    const editor = fixture(source)
    await editor.render().openComplexMaterialEditor(editor.stored().item)
    editor.textarea.selectionStart = editor.textarea.value.length; editor.textarea.selectionEnd = editor.textarea.value.length
    const event = { currentTarget: editor.textarea, clipboardData: { types: ['text/plain', 'text/html'], files: [], items: [], getData: (type: string) => type === 'text/html' ? '<h2>新回答</h2><p><strong>重要</strong></p>' : '新回答\n重要' }, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as ClipboardEvent<HTMLTextAreaElement>
    await editor.render().handleComplexEditorTextPaste(event)
    editor.textarea.value += '\n手工补充'
    await editor.render().saveComplexMaterialEditor()
    const saved = editor.stored().sourceArtifact!
    expect(saved.parts.filter((part) => part.role === 'original' && part.mimeType === 'text/html')).toHaveLength(2)
    expect(sourceArtifactCanonicalText(saved)).toContain('## 新回答')
    expect(sourceArtifactCanonicalText(saved)).toContain('手工补充')
    expect(sourceArtifactOriginalText(saved, 'text/html')).toBe('<p>原始正文</p>')
  })

  it('带来源的失败重试仍复用请求ID，避免重复写入', async () => {
    const editor = fixture(await originalSource('原始正文'))
    await editor.render().openComplexMaterialEditor(editor.stored().item)
    editor.updateComplexItem.mockRejectedValueOnce(new Error('回包丢失'))
    await editor.render().saveComplexMaterialEditor().catch(() => undefined)
    await editor.render().saveComplexMaterialEditor()
    const [first, second] = editor.updateComplexItem.mock.calls.map(([payload]) => payload)
    expect(second.requestId).toBe(first.requestId)
    expect(second.sourceArtifact).toEqual(first.sourceArtifact)
  })

  it('关闭后打开没有来源的新素材不会继承上一条原件', async () => {
    const editor = fixture(await originalSource('第一条原文'))
    await editor.render().openComplexMaterialEditor(editor.stored().item)
    editor.render().closeComplexMaterialEditor()
    const next = { ...editor.stored(), item: { ...editor.stored().item, id: 2, value: '第二条正文' }, sourceArtifact: null }
    editor.getMaterialDetail.mockResolvedValueOnce(next)
    await editor.render().openComplexMaterialEditor(next.item)
    await editor.render().saveComplexMaterialEditor()
    expect(editor.updateComplexItem.mock.calls[0][0]).toMatchObject({ id: 2, text: '第二条正文' })
    expect(editor.updateComplexItem.mock.calls[0][0].sourceArtifact).toBeUndefined()
  })

  it('校验异常的旧来源不继承，按当前正文重新保存', async () => {
    const source = { ...await originalSource('可疑旧正文'), integrityVerified: false }
    const editor = fixture(source, '当前正文')
    await editor.render().openComplexMaterialEditor(editor.stored().item)
    await editor.render().saveComplexMaterialEditor()
    expect(sourceArtifactCanonicalText(editor.stored().sourceArtifact)).toBe('当前正文')
    expect(sourceArtifactOriginalText(editor.stored().sourceArtifact, 'text/html')).toBe('')
  })

  it('保留原文快照时不把旧图片顺序和哈希覆盖到当前图片列表', async () => {
    const source = await originalSource('正文')
    source.files = [{ sortOrder: 0, fileName: '已删除.png', mimeType: 'image/png', byteLength: 100, lastModified: 1, sha256: 'a'.repeat(64) }]
    const editor = fixture(source)
    await editor.render().openComplexMaterialEditor(editor.stored().item)
    await editor.render().saveComplexMaterialEditor()
    const savedSource = editor.updateComplexItem.mock.calls[0][0].sourceArtifact as SourceArtifactDraft
    expect(savedSource.files).toEqual([])
    expect(sourceArtifactOriginalText(savedSource, 'text/html')).toBe('<p>正文</p>')
  })
})