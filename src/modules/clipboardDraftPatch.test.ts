import { describe, expect, it } from 'vitest'
import { validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'
import { createClipboardDraftPatch, applyClipboardDraftPatchResponse, clipboardStateBytes } from './clipboardDraftPatch'
import { emptyClipboardState } from './clipboardState'
import type { ClipboardState } from './clipboardTypes'

const limits = { maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024, maxRecordBytes: 10 * 1024 * 1024 }
function baseline(): ClipboardState {
  const state = emptyClipboardState()
  state.records = ['a', 'b'].map((id) => ({ id, contentHash: 'hash', capturedAt: '2026-10-28T00:00:00.000Z', title: id, plainText: '原文', text: '正文', sourceLabel: '剪贴板', status: 'pending', materialId: null, images: [] }))
  state.drafts = { a: { title: 'a', text: '原文', tags: [] }, b: { title: 'b', text: '旧稿', tags: [] } }
  return state
}
function setup() {
  const base = baseline()
  const state = { ...base, drafts: { a: { title: 'new', text: '新😀\n', tags: ['标签'] } }, session: { ...base.session, selectedIds: ['a'] } }
  const patch = createClipboardDraftPatch(base, state)!
  const normalized = validateClipboardState({ ...base, drafts: patch.drafts, session: patch.session })
  const response = { revision: 2, scope: 'scope', conflict: false, draftPatchVersion: 1, limits, draftPatch: { ...patch, drafts: normalized.drafts, session: normalized.session } }
  return { base, state, patch, response }
}

describe('剪贴板草稿增量协议', () => {
  it('只发送变化草稿，完整保存原始记录，并安全回退缓存恢复与原文改动', () => {
    const { base, state, patch, response } = setup()
    expect(patch.removedDraftIds).toEqual(['b'])
    expect(createClipboardDraftPatch({ ...base, records: [...base.records] }, state)).toBeNull()
    expect(createClipboardDraftPatch({ ...base, preferences: { ...base.preferences } }, state)).toBeNull()
    expect(createClipboardDraftPatch(null, state)).toBeNull()
    const applied = applyClipboardDraftPatchResponse(response, base, patch, 1, 'scope')
    expect(applied.state.records).toBe(base.records)
    expect(applied.state.drafts).toEqual(response.draftPatch.drafts)
    expect(applied.state.session.selectedIds).toEqual(['a'])
    // 保存期间发生的新输入仍以已确认的状态为基线，不能被回执覆盖。
    const later = { ...state, drafts: { ...state.drafts, a: { ...state.drafts.a, text: 'later' } } }
    const next = createClipboardDraftPatch(applied.state, later)!
    expect(next.drafts.a.text).toBe('later')
  })
  it('拒绝异常回执，包含重复删除项、伪造稿件和错误版本', () => {
    const { base, patch, response } = setup()
    const doubleRemoval = { ...patch, removedDraftIds: ['a', 'b'] }
    for (const invalid of [
      { ...response, scope: 'other' }, { ...response, revision: 3 }, { ...response, draftPatchVersion: 2 },
      { ...response, draftPatch: { ...response.draftPatch, drafts: { a: { ...response.draftPatch.drafts.a, text: '伪造' } } } },
    ]) expect(() => applyClipboardDraftPatchResponse(invalid, base, patch, 1, 'scope')).toThrow(/草稿已保留/)
    expect(() => applyClipboardDraftPatchResponse({ ...response, draftPatch: { ...response.draftPatch, removedDraftIds: ['a', 'a'] } }, base, doubleRemoval, 1, 'scope')).toThrow(/草稿已保留/)
    const full = { revision: 3, scope: 'scope', conflict: false, draftPatchVersion: 1, limits, state: base }
    expect(() => applyClipboardDraftPatchResponse(full, base, patch, 1, 'scope')).toThrow(/草稿已保留/)
    expect(applyClipboardDraftPatchResponse({ ...full, conflict: true }, base, patch, 1, 'scope').conflict).toBe(true)
  })
  it('精确计算完整状态的 UTF-8 容量，包含转义、Unicode 与可选字段', () => {
    const base = baseline()
    const id = '引号"\\换行\n😀'
    base.records = [...base.records, { ...base.records[0], id, plainText: '图片😀'.repeat(10000), html: undefined }]
    base.drafts = { ...base.drafts, [id]: { title: '\n"😀', text: '正文\r\n', tags: ['中', '😀'], customFields: { 'a"': 'b\\' } } }
    for (const state of [emptyClipboardState(), base, { ...base, drafts: { [id]: base.drafts[id] } }, { ...base, records: [] }]) {
      expect(clipboardStateBytes(state)).toBe(new TextEncoder().encode(JSON.stringify(state)).byteLength)
      expect(clipboardStateBytes(state)).toBe(new TextEncoder().encode(JSON.stringify(state)).byteLength)
    }
  })
  it('重组后的容量超限不接受伪造 ACK', () => {
    const { base, patch, response } = setup()
    response.draftPatch.drafts.a.text = '大'.repeat(9 * 1024 * 1024)
    expect(() => applyClipboardDraftPatchResponse(response, base, patch, 1, 'scope')).toThrow(/草稿已保留|同步响应/)
  })
})