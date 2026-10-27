import { describe, expect, it, vi } from 'vitest'
import { addClipboardCapture, clipboardPreferenceNumber, clipboardProcessedRecordIds, clipboardSaveOutcomes, copyClipboardDraftsToDataset, emptyClipboardState, mergeClipboardConflict, parseClipboardTags, rebaseClipboardAppend, selectClipboardRecords } from './clipboardState'
import type { ClipboardCapture } from './clipboardCapture'
import { CLIPBOARD_PREFERENCE_LIMITS, CLIPBOARD_STATE_MAX_BYTES, CLIPBOARD_TAG_LIMITS, validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'

const capture = (id: string): ClipboardCapture => ({ id, contentHash: id, capturedAt: '2026-10-10T00:00:00.000Z', originalText: '**原文**', title: '标题', text: '**原文**', images: [], warnings: [] })

describe('剪贴板草稿边界', () => {
  it('偏好极值与未完成的数字输入不会产生非法缓存状态', () => {
    const state = emptyClipboardState()
    for (const key of ['maxRecords', 'retentionDays', 'maxBytes'] as const) {
      const scale = key === 'maxBytes' ? 1024 * 1024 : 1
      const range = CLIPBOARD_PREFERENCE_LIMITS[key]
      expect(clipboardPreferenceNumber('1e308', range, scale)).toBe(range.max)
      expect(clipboardPreferenceNumber('-10', range, scale)).toBe(range.min)
      for (const input of ['', 'e', 'Infinity', '1e309']) expect(clipboardPreferenceNumber(input, range, scale)).toBeUndefined()
      state.preferences[key] = clipboardPreferenceNumber('1e308', range, scale)!
    }
    expect(() => validateClipboardState(state)).not.toThrow()
    expect(clipboardPreferenceNumber('0.0625', CLIPBOARD_PREFERENCE_LIMITS.maxBytes, 1024 * 1024)).toBe(65536)
  })
  it('标签在进入草稿前遵守同一协议范围，截断后重复标签合并', () => {
    const prefix = 'a'.repeat(CLIPBOARD_TAG_LIMITS.length)
    const tags = parseClipboardTags([`${prefix}甲`, `${prefix}乙`, ...Array.from({ length: 90 }, (_, index) => `标签${index}`)].join(','))
    expect(tags).toHaveLength(CLIPBOARD_TAG_LIMITS.count)
    expect(tags[0]).toBe(prefix)
    const state = emptyClipboardState(); state.session.commonTags = tags
    expect(() => validateClipboardState(state)).not.toThrow()
  })
  it('新收录按实际 JSON 单条容量检查，拒绝时既有记录、编辑和选择不变', () => {
    const state = addClipboardCapture(emptyClipboardState(), capture('old'))
    state.drafts.old.text = '已有编辑'; state.session.selectedIds = ['old']
    const incoming = { ...capture('large'), originalText: '文'.repeat(500), text: '文'.repeat(500) }
    const accepted = addClipboardCapture(state, incoming)
    const bytes = new TextEncoder().encode(JSON.stringify(accepted.records[0])).byteLength
    const baseline = JSON.stringify(state)
    expect(() => addClipboardCapture(state, incoming, bytes - 1)).toThrow(/当前内容未收录/)
    expect(JSON.stringify(state)).toBe(baseline)
    expect(addClipboardCapture(state, incoming, bytes).records).toHaveLength(2)
  })
  it('收录时只计算一次完整状态的协议容量', () => {
    const stringify = vi.spyOn(JSON, 'stringify')
    try {
      const state = addClipboardCapture(emptyClipboardState(), capture('one'))
      expect(stringify.mock.calls.filter(([value]) => value === state)).toHaveLength(1)
    } finally { stringify.mockRestore() }
  })
  it('超过协议缓存总容量的新增内容被拒绝，旧状态仍可验证恢复', () => {
    const oldText = 'o'.repeat(7 * 1024 * 1024)
    const state = addClipboardCapture(emptyClipboardState(), { ...capture('old'), originalText: oldText, text: oldText }, CLIPBOARD_STATE_MAX_BYTES)
    const incomingText = 'n'.repeat(2 * 1024 * 1024)
    expect(() => addClipboardCapture(state, { ...capture('new'), originalText: incomingText, text: incomingText }, CLIPBOARD_STATE_MAX_BYTES)).toThrow(/浏览器缓存容量/)
    expect(state.records).toHaveLength(1)
    expect(state.drafts.old.text).toBe(oldText)
    expect(() => validateClipboardState(state)).not.toThrow()
  })
  it('重复读取保持编辑稿、选择和原文', () => {
    const state = addClipboardCapture(emptyClipboardState(), capture('first'))
    state.drafts.first.text = '编辑后的内容'
    state.session.selectedIds = ['first']
    expect(addClipboardCapture(state, capture('first'))).toBe(state)
    expect(state.records[0].plainText).toBe('**原文**')
  })
  it('移出本次选择再选中仍保留编辑稿', () => {
    const state = addClipboardCapture(emptyClipboardState(), capture('first'))
    state.drafts.first.text = '保留编辑'
    const removed = selectClipboardRecords(state, [])
    expect(selectClipboardRecords(removed, ['first', 'first', 'missing']).session.selectedIds).toEqual(['first'])
    expect(removed.drafts.first.text).toBe('保留编辑')
  })
  it('清理已处理记录保留再次编辑、失败以及本次所选的稿件', () => {
    let state = emptyClipboardState()
    for (const id of ['saved', 'edited', 'failed', 'selected', 'ignored', 'pending']) state = addClipboardCapture(state, capture(id))
    for (const record of state.records) if (record.id !== 'pending') record.status = record.id === 'ignored' ? 'ignored' : 'saved'
    state.drafts.saved.saveStatus = 'saved'
    state.drafts.edited.saveStatus = 'draft'
    state.drafts.edited.text = '尚未保存的改稿'
    state.drafts.failed.saveStatus = 'failed'
    state.session.selectedIds = ['selected']
    expect(clipboardProcessedRecordIds(state).sort()).toEqual(['ignored', 'saved'])
  })
  it('保存回执只接受完整、唯一且属于本批次的逐条结果', () => {
    const saved = { clientId: 'first', status: 'saved', itemId: 1 }
    const duplicate = { clientId: 'second', status: 'duplicate', itemId: 2 }
    expect([...clipboardSaveOutcomes(['first', 'second'], [saved, duplicate]).keys()]).toEqual(['first', 'second'])
    for (const value of [undefined, [saved], [saved, saved], [saved, { ...duplicate, clientId: 'unknown' }], [saved, { ...duplicate, status: 'failed' }], [saved, { ...duplicate, itemId: 0 }]]) {
      expect(() => clipboardSaveOutcomes(['first', 'second'], value)).toThrow(/回执/)
    }
  })
  it('并发编辑保留远端和本机副本，采用本机选择时只选择副本', () => {
    const remote = addClipboardCapture(emptyClipboardState(), capture('first'))
    const local = structuredClone(remote)
    remote.drafts.first.text = '另一设备修改'
    local.drafts.first.text = '本机修改'
    local.session.selectedIds = ['first']
    const merged = mergeClipboardConflict(remote, local, true)
    expect(merged.records).toHaveLength(2)
    expect(merged.drafts.first.text).toBe('另一设备修改')
    expect(merged.drafts[merged.session.selectedIds[0]].text).toBe('本机修改')
    expect(merged.session.selectedIds[0]).not.toBe('first')
  })
  it('采用远端界面时，本机编辑仍可从历史选取', () => {
    const remote = addClipboardCapture(emptyClipboardState(), capture('first'))
    const local = structuredClone(remote)
    local.drafts.first.text = '尚未同步的本机内容'
    const merged = mergeClipboardConflict(remote, local, false)
    expect(merged.session).toBe(remote.session)
    expect(Object.values(merged.drafts).some((draft) => draft.text === '尚未同步的本机内容')).toBe(true)
  })
  it('数据集恢复复制内容时不复用旧素材库编号和素材编号', () => {
    const local = addClipboardCapture(emptyClipboardState(), capture('first'))
    local.session.selectedIds = ['first']
    local.session.targetGroupId = 3
    local.preferences.lockedGroupId = 3
    local.records[0].materialId = 9
    const restored = copyClipboardDraftsToDataset(emptyClipboardState(), local, true)
    expect(restored.session.targetGroupId).toBeNull()
    expect(restored.preferences.lockedGroupId).toBeNull()
    expect(restored.records[0].materialId).toBeNull()
    expect(restored.records[0].id).not.toBe('first')
    expect(restored.drafts[restored.session.selectedIds[0]].text).toBe('**原文**')
  })

  it('同一原始内容再次读取只补齐缺失图片，保留编辑、字段、选择和记录身份', () => {
    const firstImage = { fileName: 'first.png', mimeType: 'image/png', dataBase64: 'Zmlyc3Q=' }
    const recoveredImage = { fileName: 'recovered.png', mimeType: 'image/png', dataBase64: 'b3RoZXI=' }
    const state = addClipboardCapture(emptyClipboardState(), { ...capture('first'), images: [firstImage], warnings: ['图片「recovered.png」读取失败，未导入', '保留的来源提示'] })
    state.drafts.first = { title: '编辑标题', text: '编辑正文', tags: ['自选标签'], customFields: { note: '保留字段' }, saveStatus: 'failed', error: '保留错误' }
    state.session.selectedIds = ['first']; state.session.targetGroupId = 2
    const originalRecord = state.records[0]
    const incoming = { ...capture('another-id'), contentHash: 'first', title: '新标题不覆盖', text: '新正文不覆盖', originalText: '新原文不覆盖', images: [firstImage, recoveredImage, { ...recoveredImage, fileName: 'same-bytes.png' }] }
    const next = addClipboardCapture(state, incoming)
    expect(next.records).toHaveLength(1)
    expect(next.records[0]).toEqual({ ...originalRecord, images: [firstImage, recoveredImage], warnings: ['保留的来源提示'] })
    expect(next.drafts).toBe(state.drafts)
    expect(next.session).toBe(state.session)
    expect(next.preferences).toBe(state.preferences)
    expect(state.records[0].images).toEqual([firstImage])
    expect(addClipboardCapture(next, incoming)).toBe(next)
    expect(() => validateClipboardState(next)).not.toThrow()
  })

  it('已处理或正在保存的同摘要记录不自动补齐媒体', () => {
    const incoming = { ...capture('first'), images: [{ fileName: 'image.png', mimeType: 'image/png', dataBase64: 'aW1hZ2U=' }] }
    for (const status of ['saved', 'duplicate', 'ignored'] as const) {
      const state = addClipboardCapture(emptyClipboardState(), capture('first'))
      state.records[0].status = status
      expect(addClipboardCapture(state, incoming)).toBe(state)
    }
    for (const saveStatus of ['saving', 'queued'] as const) {
      const state = addClipboardCapture(emptyClipboardState(), capture('first'))
      state.drafts.first.saveStatus = saveStatus
      expect(addClipboardCapture(state, incoming)).toBe(state)
    }
  })

  it('重复捕获补图也检查单条容量，超限时保留完整旧状态', () => {
    const state = addClipboardCapture(emptyClipboardState(), capture('first'))
    const incoming = { ...capture('first'), images: [{ fileName: 'image.png', mimeType: 'image/png', dataBase64: 'aW1hZ2U=' }] }
    const complete = addClipboardCapture(state, incoming)
    const bytes = new TextEncoder().encode(JSON.stringify(complete.records[0])).byteLength
    const baseline = JSON.stringify(state)
    expect(() => addClipboardCapture(state, incoming, bytes - 1)).toThrow(/当前内容未收录/)
    expect(JSON.stringify(state)).toBe(baseline)
    expect(addClipboardCapture(state, incoming, bytes).records[0].images).toHaveLength(1)
  })

  it('重复捕获补图也检查缓存总容量，拒绝时不产生部分更新', () => {
    const text = 'o'.repeat(7 * 1024 * 1024)
    const state = addClipboardCapture(emptyClipboardState(), { ...capture('first'), originalText: text, text }, CLIPBOARD_STATE_MAX_BYTES)
    const incoming = { ...capture('first'), images: [{ fileName: 'large.png', mimeType: 'image/png', dataBase64: 'A'.repeat(4 * 1024 * 1024) }] }
    const baselineImages = state.records[0].images
    expect(() => addClipboardCapture(state, incoming, CLIPBOARD_STATE_MAX_BYTES)).toThrow(/浏览器缓存容量/)
    expect(state.records[0].images).toBe(baselineImages)
    expect(state.drafts.first.text).toBe(text)
  })

  it('同一基线两端新增同 ID 时，远端新增稿编辑或记录变化必须形成冲突', () => {
    const baseline = emptyClipboardState()
    const local = addClipboardCapture(baseline, capture('shared'))
    for (const mutate of [
      (remote: typeof local) => { remote.drafts.shared.text = '另一设备已编辑' },
      (remote: typeof local) => { remote.drafts.shared.tags = ['远端标签'] },
      (remote: typeof local) => { remote.records[0].status = 'saved'; remote.records[0].materialId = 7 },
      (remote: typeof local) => { remote.records[0].images = [{ fileName: 'x.png', mimeType: 'image/png', dataBase64: 'YWJj' }] },
    ]) {
      const remote = structuredClone(local); mutate(remote)
      expect(rebaseClipboardAppend(baseline, local, remote)).toBeNull()
      const merged = mergeClipboardConflict(remote, local, true, baseline)
      expect(merged.records[0].id === 'shared' || merged.records[1]?.id === 'shared').toBe(true)
      expect(merged.drafts.shared).toEqual(remote.drafts.shared)
    }
    const remote = structuredClone(local)
    expect(rebaseClipboardAppend(baseline, local, remote)?.records).toHaveLength(1)
  })

  it('冲突恢复时正文相同但图片或原始工件不同，仍保留两份记录', () => {
    const local = addClipboardCapture(emptyClipboardState(), capture('shared'))
    local.records[0].images = [{ fileName: 'local.png', mimeType: 'image/png', dataBase64: 'YWJj' }]
    const remote = addClipboardCapture(emptyClipboardState(), capture('shared'))
    for (const keepLocalSelection of [true, false]) {
      const merged = mergeClipboardConflict(remote, local, keepLocalSelection)
      expect(merged.records).toHaveLength(2)
      expect(merged.records.find((record) => record.id === 'shared')?.images).toEqual([])
      expect(merged.records.find((record) => record.id !== 'shared')?.images).toEqual(local.records[0].images)
      expect(local.records[0].id).toBe('shared')
    }
  })

  it('同摘要重读把已验证图片替换补入未编辑正文，保留标题标签字段与原始字节', () => {
    const from = '![图](https://example.test/temporary.png "说明")'
    const to = '![图](data:image/png;base64,YWJj "说明")'
    const state = addClipboardCapture(emptyClipboardState(), { ...capture('first'), text: `正文\n${from}`, warnings: ['部分图片未能落地，仍保留原始链接；链接失效后可能无法显示', '图片格式整理暂未完成，已保留正文与原始链接；可重试读取或主动粘贴', '保留来源提示'] })
    state.drafts.first = { ...state.drafts.first, title: '自选标题', tags: ['保留标签'], customFields: { note: '保留字段' }, saveStatus: 'failed', error: '旧错误' }
    state.session.selectedIds = ['first']
    const incoming = { ...capture('next'), contentHash: 'first', text: `正文\n${to}`, imageReplacements: [{ from, to }] }
    const next = addClipboardCapture(state, incoming)
    expect(next.records[0]).toEqual({ ...state.records[0], text: incoming.text, warnings: ['保留来源提示'] })
    expect(next.drafts.first).toEqual({ ...state.drafts.first, text: incoming.text })
    expect(next.records[0].plainText).toBe('**原文**')
    expect(next.session).toBe(state.session)
    expect('imageReplacements' in next.records[0]).toBe(false)
    expect(addClipboardCapture(next, incoming)).toBe(next)
  })

  it('首次收录不持久化瞬时替换证据，保留可选网页来源标签', () => {
    const incoming = { ...capture('first'), sourceLabel: '本机网页 · 测试浏览器', imageReplacements: [{ from: '原链接', to: '已下载图片' }] }
    const next = addClipboardCapture(emptyClipboardState(), incoming)
    expect(next.records[0].sourceLabel).toBe(incoming.sourceLabel)
    expect('imageReplacements' in next.records[0]).toBe(false)
    expect(incoming.imageReplacements).toHaveLength(1)
  })

  it('补读不覆盖用户正文，非图片文本变化和代码中的相同串也不能冒充媒体恢复', () => {
    const from = '![图](https://example.test/temporary.png)'
    const to = '![图](data:image/png;base64,YWJj)'
    const replacement = { from, to }
    const original = { ...capture('first'), text: `正文\n${from}`, warnings: ['部分图片未能落地，仍保留原始链接；链接失效后可能无法显示'] }
    const state = addClipboardCapture(emptyClipboardState(), original)
    state.drafts.first.text = '我自己编辑的正文'
    const incoming = { ...original, text: `正文\n${to}`, imageReplacements: [replacement], warnings: [] }
    expect(addClipboardCapture(state, incoming)).toBe(state)
    const untouched = addClipboardCapture(emptyClipboardState(), original)
    expect(addClipboardCapture(untouched, { ...incoming, text: `其他正文\n${to}` })).toBe(untouched)
    const code = addClipboardCapture(emptyClipboardState(), { ...original, text: ['```md', from, '```'].join('\n') })
    expect(addClipboardCapture(code, { ...incoming, text: ['```md', to, '```'].join('\n') })).toBe(code)
  })

  it('部分内联恢复保留尚未解决的提示，冻结稿与容量拒绝保持旧状态', () => {
    const from = '![图](https://example.test/temporary.png)'
    const to = `![图](data:image/png;base64,${'YQ=='.repeat(100)})`
    const warning = '部分图片未能落地，仍保留原始链接；链接失效后可能无法显示'
    const original = { ...capture('first'), text: from, warnings: [warning] }
    const incoming = { ...original, text: to, imageReplacements: [{ from, to }], warnings: [] }
    for (const saveStatus of ['saving', 'queued', 'saved', 'duplicate'] as const) {
      const frozen = addClipboardCapture(emptyClipboardState(), original)
      frozen.drafts.first.saveStatus = saveStatus
      expect(addClipboardCapture(frozen, incoming)).toBe(frozen)
    }
    const state = addClipboardCapture(emptyClipboardState(), original)
    const recovered = addClipboardCapture(state, incoming)
    const bytes = new TextEncoder().encode(JSON.stringify(recovered.records[0])).byteLength
    expect(() => addClipboardCapture(state, incoming, bytes - 1)).toThrow(/当前内容未收录/)
    expect(state.records[0].text).toBe(from)
    const partial = addClipboardCapture(state, { ...incoming, warnings: [warning] })
    expect(partial.records[0].text).toBe(to)
    expect(partial.records[0].warnings).toEqual([warning])
  })

})