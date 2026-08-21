import type { ClipboardEvent } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sourceArtifactCanonicalText, sourceArtifactOriginalText, type SourceArtifactDraft } from '../sourceArtifact'
import { pasteBulkMaterial, pasteRichTextAtSelection } from './materialRichPaste'

type FakePaste = {
  event: ClipboardEvent<HTMLTextAreaElement>
  prevented: () => boolean
  stopped: () => boolean
}

function textarea(value: string, start = value.length, end = start) {
  return {
    value,
    selectionStart: start,
    selectionEnd: end,
    focus: vi.fn(),
    setSelectionRange: vi.fn(),
  } as unknown as HTMLTextAreaElement
}

function pasteEvent(
  target: HTMLTextAreaElement,
  { html = '', text = '', files = [] }: { html?: string; text?: string; files?: File[] },
): FakePaste {
  let currentTarget: HTMLTextAreaElement | null = target
  let prevented = false
  let stopped = false
  const event = {
    get currentTarget() { return currentTarget },
    clipboardData: {
      files,
      items: [],
      getData: (type: string) => type === 'text/html' ? html : type === 'text/plain' ? text : '',
    },
    preventDefault: () => {
      prevented = true
      // 模拟 React 完成同步事件派发后清空 currentTarget。
      currentTarget = null
    },
    stopPropagation: () => { stopped = true },
  } as unknown as ClipboardEvent<HTMLTextAreaElement>
  return { event, prevented: () => prevented, stopped: () => stopped }
}

function installAnimationFrame() {
  vi.stubGlobal('window', {
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      callback(0)
      return 1
    },
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('material rich paste', () => {
  it('keeps the textarea reference across asynchronous rich-text conversion', async () => {
    installAnimationFrame()
    const target = textarea('前后', 1, 1)
    const paste = pasteEvent(target, {
      html: '<h2>答案</h2><p><strong>C</strong></p>',
      text: '答案\nC',
    })
    const update = vi.fn()

    await pasteRichTextAtSelection(paste.event, {
      currentValue: '前后',
      imagePrefix: 'test-image',
      targetRef: { current: target },
      update,
      onImages: vi.fn(),
      onNotice: vi.fn(),
    })

    expect(update).toHaveBeenCalledWith('前## 答案\n\n**C**后')
    expect(paste.prevented()).toBe(true)
    expect(paste.stopped()).toBe(true)
  })

  it('preserves text and images from one mixed clipboard operation', async () => {
    installAnimationFrame()
    const target = textarea('答案：')
    const image = new File(['image'], 'question.png', { type: 'image/png' })
    const paste = pasteEvent(target, {
      html: '<p><strong>C</strong></p>',
      text: 'C',
      files: [image],
    })
    const update = vi.fn()
    const onImages = vi.fn()

    await pasteRichTextAtSelection(paste.event, {
      currentValue: '答案：',
      imagePrefix: 'test-image',
      targetRef: { current: target },
      update,
      onImages,
      onNotice: vi.fn(),
    })

    expect(update).toHaveBeenCalledWith('答案：**C**')
    expect(onImages).toHaveBeenCalledTimes(1)
    expect(onImages.mock.calls[0][0]).toHaveLength(1)
  })

  it('hands the canonical body and both original clipboard MIME representations to the save flow', async () => {
    installAnimationFrame()
    const target = textarea('')
    const html = '<h2>标题</h2><p>正文&nbsp;内容</p>'
    const plain = '标题\r\n正文\u00a0内容  '
    const paste = pasteEvent(target, { html, text: plain })
    const onSourceArtifact = vi.fn()

    await pasteRichTextAtSelection(paste.event, {
      currentValue: '',
      imagePrefix: 'test-image',
      targetRef: { current: target },
      update: vi.fn(),
      onImages: vi.fn(),
      onNotice: vi.fn(),
      onSourceArtifact,
    })

    const artifact: unknown = onSourceArtifact.mock.calls[0]?.[0]
    expect(sourceArtifactCanonicalText(artifact as SourceArtifactDraft)).toBe('## 标题\n\n正文 内容')
    expect(sourceArtifactOriginalText(artifact as SourceArtifactDraft, 'text/plain')).toBe(plain)
    expect(sourceArtifactOriginalText(artifact as SourceArtifactDraft, 'text/html')).toBe(html)
  })

  it('adds an image-only paste without mutating the text', async () => {
    installAnimationFrame()
    const target = textarea('保留文本')
    const paste = pasteEvent(target, {
      files: [new File(['image'], 'question.webp', { type: 'image/webp' })],
    })
    const update = vi.fn()
    const onImages = vi.fn()

    await pasteRichTextAtSelection(paste.event, {
      currentValue: '保留文本',
      imagePrefix: 'test-image',
      targetRef: { current: target },
      update,
      onImages,
      onNotice: vi.fn(),
    })

    expect(update).not.toHaveBeenCalled()
    expect(onImages).toHaveBeenCalledTimes(1)
  })

  it('leaves a plain-text-only paste to the browser', async () => {
    installAnimationFrame()
    const target = textarea('')
    const paste = pasteEvent(target, { text: '普通文本' })
    const update = vi.fn()

    await expect(pasteRichTextAtSelection(paste.event, {
      currentValue: '',
      imagePrefix: 'test-image',
      targetRef: { current: target },
      update,
      onImages: vi.fn(),
      onNotice: vi.fn(),
    })).resolves.toBe(false)

    expect(paste.prevented()).toBe(false)
    expect(update).not.toHaveBeenCalled()
  })

  it('keeps text when a mixed clipboard is pasted into bulk input', async () => {
    const target = textarea('已有', 2, 2)
    const paste = pasteEvent(target, {
      html: '<p>新增 <strong>C</strong></p>',
      text: '新增 C',
      files: [new File(['image'], 'question.png', { type: 'image/png' })],
    })
    const onRichText = vi.fn()
    const onImages = vi.fn()

    await pasteBulkMaterial(paste.event, {
      currentValue: '已有',
      onImages,
      onRichText,
      onSwitchToComplex: vi.fn(),
      onNotice: vi.fn(),
      onFocusComplex: vi.fn(),
    })

    expect(onRichText).toHaveBeenCalledWith('已有新增 **C**')
    expect(onImages).toHaveBeenCalledTimes(1)
    expect(paste.prevented()).toBe(true)
    expect(paste.stopped()).toBe(true)
  })

  it('keeps a plain multi-paragraph response as one complex material', async () => {
    const target = textarea('')
    const paste = pasteEvent(target, { text: '第一段。\n\n第二段。  \n' })
    const onRichText = vi.fn()

    await pasteBulkMaterial(paste.event, {
      currentValue: '',
      onImages: vi.fn(),
      onRichText,
      onSwitchToComplex: vi.fn(),
      onNotice: vi.fn(),
      onFocusComplex: vi.fn(),
    })

    expect(onRichText).toHaveBeenCalledWith('第一段。\n\n第二段。  \n')
    expect(paste.prevented()).toBe(true)
  })

  it('keeps copied plain code as one complex material even without fences', async () => {
    const source = 'function trap(height) {\n  return height.reduce((sum, value) => sum + value, 0)\n}'
    const target = textarea('')
    const paste = pasteEvent(target, { text: source })
    const onRichText = vi.fn()

    await pasteBulkMaterial(paste.event, {
      currentValue: '',
      onImages: vi.fn(),
      onRichText,
      onSwitchToComplex: vi.fn(),
      onNotice: vi.fn(),
      onFocusComplex: vi.fn(),
    })

    expect(onRichText).toHaveBeenCalledWith(source)
    expect(paste.prevented()).toBe(true)
  })

  it('keeps a Chinese lecture without hash headings as one complex material', async () => {
    const source = [
      '一、总体要求',
      '坚持通用实现，避免写死项目。',
      '二、工作安排',
      '先验证规则，再接入界面。',
    ].join('\n')
    const target = textarea('')
    const paste = pasteEvent(target, { text: source })
    const onRichText = vi.fn()

    await pasteBulkMaterial(paste.event, {
      currentValue: '',
      onImages: vi.fn(),
      onRichText,
      onSwitchToComplex: vi.fn(),
      onNotice: vi.fn(),
      onFocusComplex: vi.fn(),
    })

    expect(onRichText).toHaveBeenCalledWith(source)
    expect(paste.prevented()).toBe(true)
  })
})
