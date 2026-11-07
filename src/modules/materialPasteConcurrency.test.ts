import type { ClipboardEvent } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RichClipboardResult } from '../richClipboard'
import { pasteBulkMaterial, pasteRichTextAtSelection } from './materialRichPaste'
import { createComplexMaterialEditorActions } from './createComplexMaterialEditorActions'
import { useComplexMaterialPaste } from './useComplexMaterialPaste'

vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(), useRef: (current: unknown) => ({ current }), useEffect: () => undefined, useLayoutEffect: () => undefined,
}))

const convert = vi.hoisted(() => vi.fn())
vi.mock('../richClipboard', () => ({ richClipboardResultAsync: convert }))
vi.mock('./appSupport', async (original) => ({
  ...await original<typeof import('./appSupport')>(),
  materialImagePayloads: (files: File[]) => Promise.resolve(files.map((file) => ({ fileName: file.name, mimeType: file.type, dataBase64: 'aW1hZ2U=' }))),
}))

function deferred() {
  let resolve!: (result: RichClipboardResult) => void
  const promise = new Promise<RichClipboardResult>((accept) => { resolve = accept })
  return { promise, finish: (text: string) => resolve({ text, usedHtml: true, structured: true, mathCount: 0 }) }
}

function field(value = '前后', start = 1, end = start) {
  return { value, selectionStart: start, selectionEnd: end, focus: vi.fn(), setSelectionRange: vi.fn() } as unknown as HTMLTextAreaElement
}

function event(target: HTMLTextAreaElement): ClipboardEvent<HTMLTextAreaElement> {
  return { currentTarget: target, clipboardData: { files: [], items: [], getData: (type: string) => type === 'text/html' ? '<h2>新增</h2>' : '新增' }, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as ClipboardEvent<HTMLTextAreaElement>
}

function paste(target: HTMLTextAreaElement) {
  return pasteRichTextAtSelection(event(target), { currentValue: target.value, imagePrefix: 'test', targetRef: { current: target }, update: (value) => { target.value = value }, onImages: vi.fn(), onNotice: vi.fn() })
}

function editor() {
  type Options = Parameters<typeof createComplexMaterialEditorActions>[0]
  const textarea = field('旧正文', 3)
  const updateComplexItem = vi.fn<(payload: Record<string, unknown>) => Promise<{ data: null; message: string }>>(() => Promise.resolve({ data: null, message: '已保存' }))
  const options = {
    backend: { updateComplexItem }, config: { autoDeduplicate: true },
    persistence: { runAction: async (action: () => Promise<void>) => { await action(); return true }, applyData: vi.fn() },
    refs: { request: { current: { sequence: 0, controller: null } }, imageInput: { current: null }, textarea: { current: textarea } },
    state: { complexEditorItem: { id: 1, revision: 1 }, complexEditorTitle: '', complexEditorText: '旧正文', complexEditorAssets: [], complexEditorNewImages: [], complexEditorEnabled: true, complexEditorWeight: 1, customFields: {} },
    setters: new Proxy({}, { get: () => vi.fn() }),
  } as unknown as Options
  return { textarea, options, updateComplexItem, actions: createComplexMaterialEditorActions(options).actions }
}

beforeEach(() => {
  convert.mockReset()
  vi.stubGlobal('window', { requestAnimationFrame: (callback: FrameRequestCallback) => { callback(0); return 1 } })
})
afterEach(() => vi.unstubAllGlobals())

describe('异步素材粘贴完整性', () => {
  it('转换期间移动光标仍插入最初选区', async () => {
    const conversion = deferred(); convert.mockReturnValueOnce(conversion.promise)
    const target = field()
    const pending = paste(target)
    target.selectionStart = 2; target.selectionEnd = 2
    conversion.finish('**新增**')
    await pending
    expect(target.value).toBe('前**新增**后')
  })

  it('转换期间继续输入不被旧正文覆盖', async () => {
    const conversion = deferred(); convert.mockReturnValueOnce(conversion.promise)
    const target = field()
    const pending = paste(target)
    target.value = '前后继续输入'; target.selectionStart = target.value.length; target.selectionEnd = target.value.length
    conversion.finish('**新增**')
    await pending
    expect(target.value).toBe('前**新增**后继续输入')
  })

  it('用户改写原选区时保留新文字', async () => {
    const conversion = deferred(); convert.mockReturnValueOnce(conversion.promise)
    const target = field('前旧后', 1, 2)
    const pending = paste(target)
    target.value = '前手工修改后'
    conversion.finish('**新增**')
    await pending
    expect(target.value).toBe('前**新增**手工修改后')
  })

  it('同时完成的连续粘贴均保留完整正文', async () => {
    const first = deferred(); const second = deferred()
    convert.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const target = field()
    const pending = [paste(target)]
    await vi.waitFor(() => expect(convert).toHaveBeenCalledTimes(1))
    pending.push(paste(target))
    await vi.waitFor(() => expect(convert).toHaveBeenCalledTimes(2))
    second.finish('第二段'); first.finish('第一段')
    await Promise.all(pending)
    expect(target.value).toBe('前第一段第二段后')
  })

  it('批量框切换为复杂素材期间连续粘贴仍按原顺序合并且不重复原文', async () => {
    const first = deferred(); const second = deferred()
    convert.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const target = field('已有', 2)
    const bulkTextareaRef = { current: target as HTMLTextAreaElement | null }
    const setComplexText = vi.fn()
    const actions = useComplexMaterialPaste({ bulkInput: '已有', complexText: '', bulkTextareaRef,
      complexTextAreaRef: { current: null }, setBulkInput: vi.fn(), setComplexText, sourceArtifact: null,
      setSourceArtifact: vi.fn(), addImages: vi.fn(), switchToComplex: () => { bulkTextareaRef.current = null }, setNotice: vi.fn(), focusComplex: vi.fn() })
    const pending = [actions.handleBulkMaterialPaste(event(target))]
    await vi.waitFor(() => expect(convert).toHaveBeenCalledTimes(1))
    pending.push(actions.handleBulkMaterialPaste(event(target)))
    await vi.waitFor(() => expect(convert).toHaveBeenCalledTimes(2))
    second.finish('第二段'); first.finish('第一段')
    await Promise.all(pending)
    expect(setComplexText).toHaveBeenLastCalledWith('已有第一段\n\n第二段')
  })

  it.each(['纯图片', '已取消'])('前一bulk粘贴%s时，后一贴仍迁移已有输入', async (previous) => {
    const conversion = deferred(); convert.mockReturnValueOnce(conversion.promise)
    const target = field('已有输入', 4)
    const onRichText = vi.fn()
    const options = { currentValue: target.value, onImages: vi.fn(), onRichText, onSourceArtifact: vi.fn(), onSwitchToComplex: vi.fn(), onNotice: vi.fn(), onFocusComplex: vi.fn() }
    const firstEvent = event(target)
    if (previous === '纯图片') Object.assign(firstEvent.clipboardData, { files: [new File(['image'], '图.png', { type: 'image/png' })], getData: () => '' })
    let active = true
    const first = pasteBulkMaterial(firstEvent, { ...options, isCurrent: () => active })
    if (previous === '已取消') {
      await vi.waitFor(() => expect(convert).toHaveBeenCalledTimes(1))
      active = false
      const next = deferred(); convert.mockReturnValueOnce(next.promise)
      const second = pasteBulkMaterial(event(target), options)
      conversion.finish('旧粘贴'); next.finish('新增正文')
      await Promise.all([first, second])
    } else {
      const second = pasteBulkMaterial(event(target), options)
      conversion.finish('新增正文')
      await Promise.all([first, second])
    }
    expect(onRichText).toHaveBeenLastCalledWith('已有输入新增正文')
  })

  it('编辑器立即保存也等待粘贴，并保留用户同时输入的正文', async () => {
    const conversion = deferred(); convert.mockReturnValueOnce(conversion.promise)
    const fixture = editor()
    const pasted = fixture.actions.handleComplexEditorTextPaste(event(fixture.textarea))
    const saved = fixture.actions.saveComplexMaterialEditor()
    await Promise.resolve()
    expect(fixture.updateComplexItem).not.toHaveBeenCalled()
    fixture.textarea.value = '旧正文继续输入'
    conversion.finish('**新增**')
    await Promise.all([pasted, saved])
    expect(fixture.updateComplexItem).toHaveBeenCalledWith(expect.objectContaining({ id: 1, text: '旧正文**新增**继续输入' }))
  })


  it('等待粘贴后的保存读取重新渲染产生的最新图片状态', async () => {
    const conversion = deferred(); convert.mockReturnValueOnce(conversion.promise)
    const fixture = editor()
    const pasted = fixture.actions.handleComplexEditorTextPaste(event(fixture.textarea))
    const saved = fixture.actions.saveComplexMaterialEditor()
    fixture.options.state = { ...fixture.options.state, complexEditorNewImages: [new File(['image'], '新增.png', { type: 'image/png' })] }
    createComplexMaterialEditorActions(fixture.options)
    conversion.finish('**新增**')
    await Promise.all([pasted, saved])
    expect(fixture.updateComplexItem).toHaveBeenCalledWith(expect.objectContaining({ newImages: [{ fileName: '新增.png', mimeType: 'image/png', dataBase64: 'aW1hZ2U=' }] }))
  })

  it('原文本框被新建素材窗口替换后不回写旧粘贴', async () => {
    const conversion = deferred(); convert.mockReturnValueOnce(conversion.promise)
    const target = field()
    const targetRef = { current: target }
    const update = vi.fn()
    const pending = pasteRichTextAtSelection(event(target), { currentValue: target.value, imagePrefix: 'test', targetRef, update, onImages: vi.fn(), onNotice: vi.fn() })
    targetRef.current = field('新草稿')
    conversion.finish('**旧粘贴**')
    await pending
    expect(update).not.toHaveBeenCalled()
    expect(targetRef.current.value).toBe('新草稿')
  })

  it('等待粘贴期间连点保存只发出一次更新', async () => {
    const conversion = deferred(); convert.mockReturnValueOnce(conversion.promise)
    const fixture = editor()
    const pasted = fixture.actions.handleComplexEditorTextPaste(event(fixture.textarea))
    const first = fixture.actions.saveComplexMaterialEditor()
    const second = fixture.actions.saveComplexMaterialEditor()
    conversion.finish('**新增**')
    await Promise.all([pasted, first, second])
    expect(fixture.updateComplexItem).toHaveBeenCalledTimes(1)
  })

  it('更新回包丢失后重试相同内容沿用请求标识', async () => {
    const fixture = editor()
    fixture.updateComplexItem.mockRejectedValueOnce(new Error('回包丢失'))
    await fixture.actions.saveComplexMaterialEditor().catch(() => undefined)
    await fixture.actions.saveComplexMaterialEditor()
    const first = fixture.updateComplexItem.mock.calls[0]?.[0] as Record<string, unknown> | undefined
    const second = fixture.updateComplexItem.mock.calls[1]?.[0] as Record<string, unknown> | undefined
    expect(first?.requestId).toEqual(expect.any(String))
    expect(second?.requestId).toBe(first?.requestId)
  })

  it('关闭编辑器后迟到粘贴及等待中的保存不再写入', async () => {
    const conversion = deferred(); convert.mockReturnValueOnce(conversion.promise)
    const fixture = editor()
    const pasted = fixture.actions.handleComplexEditorTextPaste(event(fixture.textarea))
    const saved = fixture.actions.saveComplexMaterialEditor()
    fixture.actions.closeComplexMaterialEditor()
    conversion.finish('**新增**')
    await Promise.all([pasted, saved])
    expect(fixture.textarea.value).toBe('旧正文')
    expect(fixture.updateComplexItem).not.toHaveBeenCalled()
  })
})