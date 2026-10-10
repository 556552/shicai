import { describe, expect, it, vi } from 'vitest'
import { emptyClipboardState } from './clipboardState'
import { normalizeNativeClipboardRecords } from './clipboardNativeRecords'

vi.mock('../richClipboard', () => ({ richClipboardResultAsync: vi.fn(async (source: { getData: (type: string) => string }) => {
  if (source.getData('text/html') === 'broken') throw new Error('conversion failure')
  return { text: source.getData('text/html') ? '# 保留标题\n\n**完整加粗**' : source.getData('text/plain'), htmlTooLarge: false }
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
    expect(normalized.drafts.native.text).toContain('**完整加粗**')
    expect(normalized.drafts.native.title).toBe('保留标题')
    expect(normalized.records[0].normalizationVersion).toBe(1)
    expect(await normalizeNativeClipboardRecords(normalized)).toBe(normalized)
    expect(state.records[0].text).toBe('纯文本')
  })
  it('用户的标题、正文、字段和标签在转换后保留', async () => {
    const state = nativeState(); state.drafts.native = { title: '自定义标题', text: '用户修改', tags: ['重点'], customFields: { code: '01' } }
    const normalized = await normalizeNativeClipboardRecords(state)
    expect(normalized.drafts.native).toEqual(state.drafts.native)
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