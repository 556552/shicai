import { describe, expect, it, vi } from 'vitest'
import { emptyClipboardState } from './clipboardState'
import { normalizeNativeClipboardRecords } from './clipboardNativeRecords'
import { validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'

vi.mock('../richClipboard', () => ({ richClipboardResultAsync: vi.fn((source: { getData: (type: string) => string }) => {
  if (source.getData('text/html') === 'broken') throw new Error('conversion failure')
  return Promise.resolve({ text: source.getData('text/html') ? '# 保留标题\n\n**完整加粗**' : source.getData('text/plain'), htmlTooLarge: false })
}) }))

function nativeState() {
  const state = emptyClipboardState()
  state.records = [{ id: 'native', contentHash: 'hash', capturedAt: '2026-10-10T00:00:00.000Z', title: '旧标题', plainText: '纯文本', html: '<h1>保留标题</h1>', text: '纯文本', images: [], sourceLabel: 'Word', status: 'pending', materialId: null, captureMode: 'native-clipboard', normalizationVersion: 0 }]
  return state
}
describe('原生富文本一次规范化', () => {
  it('使用既有转换器整理未编辑字段，后续访问不再重做', async () => {
    const state = nativeState(); state.drafts.native = { title: '旧标题', text: '纯文本', tags: [] }
    const normalized = await normalizeNativeClipboardRecords(state)
    expect(normalized.records[0].text).toContain('**完整加粗**')
    expect(normalized.records[0].title).toBe('保留标题')
    expect(normalized.drafts.native).toBeUndefined()
    expect(normalized.records[0].normalizationVersion).toBe(1)
    expect(await normalizeNativeClipboardRecords(normalized)).toBe(normalized)
    expect(state.records[0].text).toBe('纯文本')
  })
  it('用户的标题、正文、字段和标签在转换后保留', async () => {
    const state = nativeState(); state.drafts.native = { title: '自定义标题', text: '用户修改', tags: ['重点'], customFields: { code: '01' } }
    const normalized = await normalizeNativeClipboardRecords(state)
    expect(normalized.drafts.native).toEqual(state.drafts.native)
  })
  it('未编辑原生内容不额外复制正文草稿，接近容量时仍可同步', async () => {
    const state = nativeState()
    state.records[0] = { ...state.records[0], html: undefined, plainText: 'x'.repeat(24000), text: 'x'.repeat(24000) }
    state.preferences.maxBytes = 65536
    const normalized = await normalizeNativeClipboardRecords(state, { maxBytes: 65536, maxRecordBytes: 60000 })
    expect(normalized.records[0].normalizationVersion).toBe(1)
    expect(normalized.drafts).toEqual({})
    expect(new TextEncoder().encode(JSON.stringify(normalized)).length).toBeLessThan(65536)
  })
  it('旧缓存的已整理正文镜像可释放容量，但保留标签和编辑状态', async () => {
    const state = nativeState()
    state.records[0].normalizationVersion = 1
    state.drafts.native = { title: state.records[0].title, text: state.records[0].text, tags: [] }
    const normalized = await normalizeNativeClipboardRecords(state)
    expect(normalized.drafts).toEqual({})
    expect(state.drafts.native).toBeDefined()
    for (const patch of [{ tags: ['重点'] }, { saveStatus: 'failed' as const }, { customFields: { review: false } }]) {
      const edited = { ...state, drafts: { native: { ...state.drafts.native, ...patch } } }
      expect(await normalizeNativeClipboardRecords(edited)).toBe(edited)
    }
  })
  it('缓存验证补出的 draft 状态仍能释放待保存镜像，但已处理记录的显式改稿不清理', async () => {
    const state = nativeState()
    state.records[0].normalizationVersion = 1
    state.drafts.native = { title: state.records[0].title, text: state.records[0].text, tags: [] }
    const cached = validateClipboardState(state)
    expect(cached.drafts.native.saveStatus).toBe('draft')
    const compacted = await normalizeNativeClipboardRecords(cached)
    expect(compacted.drafts).toEqual({})
    expect(compacted.records[0]).toEqual(cached.records[0])
    expect(cached.drafts.native).toBeDefined()
    for (const status of ['saved', 'duplicate', 'ignored'] as const) {
      const edited = { ...cached, records: [{ ...cached.records[0], status }] }
      expect(await normalizeNativeClipboardRecords(edited)).toBe(edited)
      expect(edited.drafts.native.saveStatus).toBe('draft')
    }
  })
  it('整理超出整库容量时保留原文与编辑稿，释放容量后可再转换', async () => {
    const state = nativeState(); state.drafts.native = { title: '自定义标题', text: '已编辑', tags: ['重点'] }
    const baselineBytes = new TextEncoder().encode(JSON.stringify(state)).length
    const normalized = await normalizeNativeClipboardRecords(state, { maxBytes: baselineBytes, maxRecordBytes: 65536 })
    expect(normalized).toBe(state)
    expect(normalized.records[0].normalizationVersion).toBe(0)
    expect(normalized.records[0].html).toBe(state.records[0].html)
    expect(normalized.drafts.native).toEqual(state.drafts.native)
    expect((await normalizeNativeClipboardRecords(normalized)).records[0].normalizationVersion).toBe(1)
  })
  it('单条转换容量独立生效，容量提示不改原文且不阻断下一条', async () => {
    const state = nativeState()
    state.records.unshift({ ...state.records[0], id: 'large', html: undefined, text: 'x'.repeat(1000), plainText: 'x'.repeat(1000) })
    const normalized = await normalizeNativeClipboardRecords(state, { maxRecordBytes: 900 })
    expect(normalized.records[0].text).toBe(state.records[0].text)
    expect(normalized.records[0].normalizationVersion).toBe(0)
    expect(normalized.records[1].normalizationVersion).toBe(1)
    expect(normalized.drafts).toEqual({})
  })
  it('重试成功移除过期的容量提示，但保留来源程序的其他提示', async () => {
    const state = nativeState()
    state.records[0].warnings = ['来源程序提示', '整理后的格式超过历史容量，已保留原文和编辑稿；清理部分历史后重新打开可重试']
    const restored = await normalizeNativeClipboardRecords(state)
    expect(restored.records[0].normalizationVersion).toBe(1)
    expect(restored.records[0].warnings).toEqual(['来源程序提示'])
  })
  it('某条转换失败只加可行动提示，不阻断其他条或丢失原文', async () => {
    const state = nativeState(); state.records.unshift({ ...state.records[0], id: 'broken', html: 'broken' })
    state.drafts.broken = { title: '用户标题', text: '已修改正文', tags: [] }
    const normalized = await normalizeNativeClipboardRecords(state)
    expect(normalized.records[0].normalizationVersion).toBe(0)
    expect(normalized.records[0].html).toBe('broken')
    expect(normalized.records[0].warnings![0]).toMatch(/已保留/)
    expect(normalized.drafts.broken.text).toBe('已修改正文')
    expect(normalized.records[1].normalizationVersion).toBe(1)
    expect(await normalizeNativeClipboardRecords(normalized)).toBe(normalized)
  })
})