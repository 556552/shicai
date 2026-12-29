import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { normalizeMaterialFieldSchema } from '../customFields'
import { captureClipboardSourceArtifact } from '../sourceArtifact'
import { ClipboardSaveDialog } from './ClipboardSaveDialog'
import { clipboardMissingFields } from './clipboardState'
import type { ClipboardRecord, ClipboardSaveDialogProps, ClipboardState } from './clipboardTypes'

vi.mock('../ui/DialogPortal', () => ({ DialogPortal: ({ children }: { children: ReactNode }) => children }))

function record(id: string, text = `原始内容 ${id}`): ClipboardRecord {
  return { id, contentHash: id, capturedAt: '2026-10-10T12:00:00Z', title: `标题 ${id}`, plainText: text, text, sourceLabel: '复制内容', status: 'pending', materialId: null, images: [] }
}

function propsFor(patch: Partial<ClipboardState> = {}): ClipboardSaveDialogProps {
  return {
    state: {
      schemaVersion: 1,
      records: [record('a'), record('b')],
      drafts: { a: { title: '编辑后的标题', text: '编辑后的正文', tags: [] }, b: { title: '第二条标题', text: '第二条正文', tags: [] } },
      session: { selectedIds: ['a', 'b'], targetGroupId: 4, commonTags: [], activeTab: 'edit', open: true },
      preferences: { captureEnabled: false, recentGroupId: 4, lockedGroupId: null, maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024 },
      ...patch,
    },
    groups: [{ id: 4, name: '学习笔记', displayConfig: {}, itemCount: 0, createdAt: '', updatedAt: '' }],
    busy: false, reading: false, notice: '', conflict: false, latestRecordId: 'a',
    onApplySelection: vi.fn(), onDraftChange: vi.fn(), onRemove: vi.fn(), onTargetGroupChange: vi.fn(), onToggleLock: vi.fn(), onCreateGroup: vi.fn(), onCommonTagsChange: vi.fn(), onTabChange: vi.fn(), onReadCurrent: vi.fn(), onPaste: vi.fn(), onAddLatest: vi.fn(), onSave: vi.fn(), onClose: vi.fn(), onIgnoreSelected: vi.fn(), onDeleteRecord: vi.fn(), onClearProcessed: vi.fn(), onPreferencesChange: vi.fn(), onRestoreConflict: vi.fn(), onKeepCurrentDraft: vi.fn(),
  }
}

function saveButton(html: string) {
  return [...html.matchAll(/<(?:button)\b[^>]*>[\s\S]*?<\/button>/g)].map((match) => match[0]).find((button) => /(?:保存|重试保存).*条素材/.test(button)) ?? ''
}

describe('clipboard save dialog', () => {
  it('keeps record order, edited drafts and independent block regions when selecting several records', () => {
    const props = propsFor()
    props.state.session.selectedIds = ['b', 'missing', 'a']
    const html = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(html.indexOf('data-clipboard-record="b"')).toBeLessThan(html.indexOf('data-clipboard-record="a"'))
    expect(html).toContain('第 1 条素材正文')
    expect(html).toContain('第二条正文')
    expect(html).toContain('编辑后的正文')
    expect(html).toContain('所选内容块列表，整体滚动')
    expect(html).toContain('第 2 条正文，独立滚动')
    expect(saveButton(html)).toContain('保存')
    expect(saveButton(html)).toContain('2 条素材')
    expect(saveButton(html)).not.toContain('disabled')
  })

  it('shows immutable original text safely while each record keeps its edited body', () => {
    const props = propsFor({ records: [record('a', '<script>alert(1)</script> **复制原文**'), record('b')] })
    props.state.session.activeTab = 'original'
    const html = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; **复制原文**')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).not.toContain('编辑后的正文')
    expect(props.state.drafts.a.text).toBe('编辑后的正文')
  })

  it('keeps failed drafts visible and reports saved, duplicate and queued results distinctly', () => {
    const props = propsFor()
    props.state.drafts.a.saveStatus = 'failed'
    props.state.drafts.a.error = '网络中断'
    props.saveSummary = { saved: 1, duplicate: 2, failed: 1, queued: 3, libraryName: '学习笔记' }
    const html = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(html).toContain('网络中断。正文仍保留，可再次保存。')
    expect(html).toContain('已保存 1 条到「学习笔记」；已有相同素材 2 条；失败 1 条；等待保存 3 条')
    expect(saveButton(html)).toContain('重试保存')
    expect(saveButton(html)).not.toContain('disabled')
  })

  it('recovers HTML-only original MIME text without displaying it as unsafe HTML', async () => {
    const props = propsFor()
    props.state.session.activeTab = 'original'
    props.state.records[0].plainText = ''
    props.state.records[0].sourceArtifact = (await captureClipboardSourceArtifact({ types: ['text/html'], getData: (type) => type === 'text/html' ? '<b>原始 HTML 内容</b>' : '' })) ?? undefined
    const html = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(html).toContain('&lt;b&gt;原始 HTML 内容&lt;/b&gt;')
    expect(html).not.toContain('<b>原始 HTML 内容</b>')
  })

  it('requires a valid target and body, but allows saving an already saved record to another library', () => {
    const props = propsFor()
    props.state.records[0].status = 'saved'
    props.state.drafts.a.saveStatus = 'saved'
    expect(saveButton(renderToStaticMarkup(<ClipboardSaveDialog {...props} />))).not.toContain('disabled')
    props.state.session.targetGroupId = 99
    const unavailable = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(unavailable).toContain('目标素材库不可用，请重新选择。内容仍保留。')
    expect(saveButton(unavailable)).toContain('disabled')
    props.state.session.targetGroupId = 4
    props.state.drafts.a.text = ' '
    expect(saveButton(renderToStaticMarkup(<ClipboardSaveDialog {...props} />))).toContain('disabled')
    props.state.records[0].images = [{ fileName: 'picture.png', mimeType: 'image/png', dataBase64: 'AA==' }]
    expect(saveButton(renderToStaticMarkup(<ClipboardSaveDialog {...props} />))).not.toContain('disabled')
  })

  it('uses target-library defaults and accepts false and zero for required fields', () => {
    const schema = normalizeMaterialFieldSchema({ fields: [
      { id: 'count', name: '数量', type: 'number', required: true },
      { id: 'flag', name: '确认', type: 'boolean', required: true },
      { id: 'category', name: '分类', type: 'text', required: true, defaultValue: '笔记' },
      { id: 'empty', name: '说明', type: 'text', required: true },
    ] })
    expect(clipboardMissingFields(schema, { title: '', text: '', tags: [], customFields: { count: 0, flag: false, empty: ' ' } })).toEqual(['说明'])
    const props = propsFor()
    props.groups[0].fieldSchema = schema
    const html = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(html).toContain('素材的必填字段尚未填写')
    expect(html).toContain('素材字段 · 请填写')
    expect(saveButton(html)).toContain('disabled')
  })

  it('pauses saving during a version conflict and exposes both recovery actions', () => {
    const props = propsFor()
    props.conflict = true
    const html = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(html).toContain('本机有差异的编辑会另存为待保存副本')
    expect(html).toContain('使用同步版本')
    expect(html).toContain('以当前草稿继续')
    expect(saveButton(html)).toContain('disabled')
  })

  it('blocks saving while capture is still reading so late images cannot be marked saved', () => {
    const props = propsFor()
    props.reading = true
    expect(saveButton(renderToStaticMarkup(<ClipboardSaveDialog {...props} />))).toContain('disabled')
  })

  it('separates current capture, historical latest and draft sync without adding old history after an empty read', () => {
    const props = propsFor()
    props.state.session.selectedIds = ['b']
    props.notice = '本次读取：没有可保存的文字或图片'
    props.syncStatus = '已同步到当前工作区'
    Object.assign(props, { currentRecordId: null, autoCaptureStatus: '此浏览器需点击读取或主动粘贴' })
    const html = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(html).toContain('本次采集与操作结果')
    expect(html).toContain('草稿同步：已同步到当前工作区')
    expect(html).toContain('此浏览器需点击读取或主动粘贴')
    expect(html).not.toContain('添加最新一条')
    expect(html).not.toContain('添加本次识别内容')
  })

  it('offers the current capture explicitly without replacing an existing selected draft', () => {
    const props = propsFor()
    props.state.session.selectedIds = ['b']
    Object.assign(props, { currentRecordId: 'a' })
    const html = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(html).toContain('本次识别：标题 a（尚未加入本次保存）')
    expect(html).toContain('添加本次识别内容')
    expect(html).toContain('第二条正文')
    expect(html).not.toContain('编辑后的正文')
  })


  it('does not warn that successfully normalized native records still need conversion', () => {
    const props = propsFor()
    props.state.records[0].captureMode = 'native-clipboard'
    props.state.records[0].normalizationVersion = 2
    expect(renderToStaticMarkup(<ClipboardSaveDialog {...props} />)).not.toContain('阅读格式尚未整理')
    props.state.records[0].status = 'saved'
    props.state.records[0].normalizationVersion = 1
    expect(renderToStaticMarkup(<ClipboardSaveDialog {...props} />)).not.toContain('阅读格式尚未整理')
    props.state.records[0].status = 'pending'
    props.state.records[0].normalizationVersion = 0
    expect(renderToStaticMarkup(<ClipboardSaveDialog {...props} />)).toContain('阅读格式尚未整理')
  })

  it('wraps clickable clipboard images in real buttons instead of role=button imgs', () => {
    const props = propsFor()
    props.state.records[0].images = [{ fileName: 'picture.png', mimeType: 'image/png', dataBase64: 'AA==' }]
    const html = renderToStaticMarkup(<ClipboardSaveDialog {...props} />)
    expect(html).toContain('clipboard-image-trigger')
    expect(html).not.toContain('role="button"')
  })

})