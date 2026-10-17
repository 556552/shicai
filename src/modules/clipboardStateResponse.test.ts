import { describe, expect, it } from 'vitest'
import { emptyClipboardState } from './clipboardState'
import { validateClipboardStateResponse } from './clipboardStateResponse'
import { CLIPBOARD_WRITE_PROTOCOL_VERSION } from '../../shared/clipboardCommandSchemas.mjs'

const response = () => ({ revision: 2, scope: 'workspace', conflict: false, limits: { maxRecords: 100, retentionDays: 30, maxBytes: 12 * 1024 * 1024, maxRecordBytes: 10 * 1024 * 1024 }, state: emptyClipboardState() })

describe('剪贴板同步响应边界', () => {
  it('验证摘要和完整快照，不更改响应中的草稿或元数据', () => {
    expect(() => validateClipboardStateResponse({ revision: 0, scope: 'workspace', pendingCount: 2, captureEnabled: false }, true)).not.toThrow()
    const value = response()
    value.state.records = [{ id: 'a', contentHash: 'hash', capturedAt: '2026-10-10T00:00:00Z', title: '标题', plainText: '原文', text: '正文', sourceLabel: '来源', images: [], status: 'pending', materialId: null }]
    value.state.drafts.a = { title: '  用户标题  ', text: '  编辑正文\n', tags: ['标签'] }
    const snapshot = JSON.stringify(value)
    expect(() => validateClipboardStateResponse(value)).not.toThrow()
    expect(JSON.stringify(value)).toBe(snapshot)
  })
  it('缺少消费字段、异常数字和不支持的未来版本都先拒绝', () => {
    for (const patch of [{ state: { schemaVersion: 1 } }, { state: { ...emptyClipboardState(), records: undefined } }, { revision: NaN }, { scope: '' }, { limits: { ...response().limits, maxRecordBytes: -1 } }, { state: { ...emptyClipboardState(), schemaVersion: 3 } }]) {
      expect(() => validateClipboardStateResponse({ ...response(), ...patch })).toThrow(/草稿已保留/)
    }
    for (const patch of [{ pendingCount: -1 }, { pendingCount: 1.5 }, { captureEnabled: undefined }]) {
      expect(() => validateClipboardStateResponse({ revision: 0, scope: 'workspace', pendingCount: 0, captureEnabled: false, ...patch }, true)).toThrow(/草稿已保留/)
    }
    expect(() => validateClipboardStateResponse({ ...response(), minWriteProtocolVersion: CLIPBOARD_WRITE_PROTOCOL_VERSION + 1 })).toThrow(/更新网页/)
  })
  it('新版原生整理记录可读取，保留旧版本记录兼容', () => {
    const value = response()
    value.state.records = [{ id: 'native', contentHash: 'hash', capturedAt: '2026-10-17T00:00:00Z', title: '标题', plainText: '原文', text: '完整正文', sourceLabel: '来源', images: [], status: 'pending', materialId: null, captureMode: 'native-clipboard', normalizationVersion: 2 }]
    expect(() => validateClipboardStateResponse({ ...value, minWriteProtocolVersion: 3 })).not.toThrow()
  })
  it('验证器的请求默认值不能掩盖缺失的响应数组和字符串', () => {
    const state = emptyClipboardState()
    for (const patch of [{ session: { ...state.session, commonTags: undefined } }, { preferences: { ...state.preferences, maxBytes: undefined } }, { records: [{ id: 'a', contentHash: 'hash', capturedAt: '2026-10-10T00:00:00Z', title: 1, text: '正文', plainText: '原文', sourceLabel: '来源', images: [], status: 'pending', materialId: null }] }]) {
      expect(() => validateClipboardStateResponse({ ...response(), state: { ...state, ...patch } })).toThrow(/草稿已保留/)
    }
  })
})