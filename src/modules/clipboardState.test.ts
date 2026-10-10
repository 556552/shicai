import { describe, expect, it } from 'vitest'
import { addClipboardCapture, copyClipboardDraftsToDataset, emptyClipboardState, mergeClipboardConflict, selectClipboardRecords } from './clipboardState'
import type { ClipboardCapture } from './clipboardCapture'

const capture = (id: string): ClipboardCapture => ({ id, contentHash: id, capturedAt: '2026-10-10T00:00:00.000Z', originalText: '**原文**', title: '标题', text: '**原文**', images: [], warnings: [] })

describe('剪贴板草稿边界', () => {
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
})