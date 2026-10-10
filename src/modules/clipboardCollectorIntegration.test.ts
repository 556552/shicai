import { describe, expect, it } from 'vitest'
import { sourceArtifactDownloadName, verifiedSourceArtifactBytes } from './sourceArtifactDownload'
import { addClipboardCapture, copyClipboardDraftsToDataset, emptyClipboardState, mergeClipboardConflict, rebaseClipboardAppend } from './clipboardState'
import { mergeNativeClipboardDuplicates } from './clipboardRecordMerge'
import type { ClipboardRecord } from './clipboardTypes'
import type { SourceArtifactPart } from '../sourceArtifact'

const capture = (id: string) => ({ id, contentHash: id, capturedAt: '2026-10-10T00:00:00.000Z', originalText: '**原文**', title: '标题', text: '**原文**', images: [], warnings: [] })
const raw = (dataBase64 = 'YWJj'): SourceArtifactPart => ({ role: 'original', mimeType: 'text/rtf', encoding: 'binary', dataBase64, byteLength: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' })
const native = (id: string): ClipboardRecord => ({ ...capture(id), plainText: '**原文**', sourceLabel: 'Word', status: 'pending', materialId: null, captureMode: 'native-clipboard', normalizationVersion: 1,
  captureMeta: { deviceId: 'device', eventId: 'event', captureHash: 'hash' }, sourceArtifact: { schemaVersion: 2, sourceKind: 'clipboard', captureMode: 'native-clipboard', capturedAt: '2026-10-10T00:00:00.000Z', primaryMimeType: 'text/rtf', parts: [raw()], files: [] } })

describe('助手与网页合并边界', () => {
  it('助手只追加时重放本机修改和删除，不覆盖选中内容', () => {
    const baseline = addClipboardCapture(addClipboardCapture(emptyClipboardState(), capture('old')), capture('edit'))
    const local = structuredClone(baseline)
    local.records = local.records.filter((record) => record.id !== 'old'); delete local.drafts.old
    local.drafts.edit.text = '本机编辑'; local.session.selectedIds = ['edit']; local.preferences.lockedGroupId = 2
    const remote = structuredClone(baseline); remote.records.unshift(native('new'))
    const merged = rebaseClipboardAppend(baseline, local, remote)!
    expect(merged.records.map((record) => record.id)).toEqual(['new', 'edit'])
    expect(merged.drafts.edit.text).toBe('本机编辑'); expect(merged.session.selectedIds).toEqual(['edit'])
    expect(merged.preferences.lockedGroupId).toBe(2)
    expect(local.records).toHaveLength(1)
  })
  it('同稿修改、远端删除与偏好变更必须保留为真实冲突', () => {
    const baseline = addClipboardCapture(emptyClipboardState(), capture('old'))
    const local = structuredClone(baseline); local.drafts.old.text = '本机'
    for (const mutate of [(remote: typeof baseline) => { remote.drafts.old.text = '远端' }, (remote: typeof baseline) => { remote.records = []; remote.drafts = {} }, (remote: typeof baseline) => { remote.preferences.captureEnabled = true }]) {
      const remote = structuredClone(baseline); mutate(remote)
      expect(rebaseClipboardAppend(baseline, local, remote)).toBeNull()
    }
  })
  it('远端删除的原生事件恢复为新记录，不能复活旧事件或携带旧采集身份', () => {
    const local = emptyClipboardState(); local.records = [native('native:device:event')]; local.session.selectedIds = [local.records[0].id]
    for (const merged of [mergeClipboardConflict(emptyClipboardState(), local, true), copyClipboardDraftsToDataset(emptyClipboardState(), local, true)]) {
      expect(merged.records[0].id).toMatch(/^copy:/); expect(merged.records[0].captureMeta).toBeUndefined()
      expect(merged.records[0].sourceArtifact?.parts).toEqual(local.records[0].sourceArtifact?.parts)
    }
  })
  it('使用同步版本尊重另一设备删除，仍保留本机编辑后的独立副本', () => {
    const baseline = emptyClipboardState(); baseline.records = [native('deleted')]
    const unchanged = mergeClipboardConflict(emptyClipboardState(), structuredClone(baseline), false, baseline)
    expect(unchanged.records).toHaveLength(0)
    const local = structuredClone(baseline); local.drafts.deleted = { title: '新标题', text: '尚未保存的编辑', tags: [] }
    const retained = mergeClipboardConflict(emptyClipboardState(), local, false, baseline)
    expect(retained.records[0].id).toMatch(/^copy:/)
    expect(retained.drafts[retained.records[0].id].text).toBe('尚未保存的编辑')
    expect(retained.records[0].captureMeta).toBeUndefined()
  })
  it('双来源相同正文、图片合并为现有记录并保留原始 RTF，已有编辑不丢', () => {
    const state = addClipboardCapture(emptyClipboardState(), capture('web'))
    state.drafts.web.text = '用户已经编辑'; state.session.selectedIds = ['web']
    state.records.unshift(native('native:device:event'))
    const merged = mergeNativeClipboardDuplicates(state, new Set(['web']))
    expect(merged.records).toHaveLength(1); expect(merged.records[0].id).toBe('web')
    expect(merged.records[0].sourceArtifact?.parts[0].dataBase64).toBe('YWJj')
    expect(merged.drafts.web.text).toBe('用户已经编辑')
  })
  it('不同图片、内容或过多原件不能为了去重被删除', () => {
    const state = addClipboardCapture(emptyClipboardState(), capture('web'))
    const record = native('native'); record.images = [{ fileName: 'x.png', mimeType: 'image/png', dataBase64: 'YWJj' }]
    state.records.unshift(record)
    expect(mergeNativeClipboardDuplicates(state).records).toHaveLength(2)
    record.sourceArtifact!.parts = [raw()]
    record.images = []
    expect(mergeNativeClipboardDuplicates(state, new Set(['web']), 100).records).toHaveLength(2)
    record.images = []; record.sourceArtifact!.parts = Array.from({ length: 32 }, () => raw())
    state.records[1].sourceArtifact = { ...record.sourceArtifact!, parts: [{ ...raw(), mimeType: 'text/plain' }] }
    expect(mergeNativeClipboardDuplicates(state).records).toHaveLength(2)
  })
  it('同一富文本的原始附件顺序和元数据不因来源合并重排', () => {
    const state = emptyClipboardState(); state.records = [native('old'), native('new')]
    state.records[0].sourceArtifact!.files = [{ sortOrder: 7, fileName: 'old.png', mimeType: 'image/png', byteLength: 3, lastModified: 42, sha256: 'old' }]
    state.records[1].sourceArtifact!.files = [{ sortOrder: 0, fileName: 'new.png', mimeType: 'image/png', byteLength: 3, lastModified: 22, sha256: 'new' }]
    const merged = mergeNativeClipboardDuplicates(state, new Set(['old']))
    expect(merged.records[0].sourceArtifact!.files[0]).toEqual(state.records[0].sourceArtifact!.files[0])
  })
})

describe('原始来源下载校验', () => {
  it('校验原始二进制长度和摘要，下载不改变字节', async () => {
    expect([...await verifiedSourceArtifactBytes(raw())]).toEqual([97, 98, 99])
    await expect(verifiedSourceArtifactBytes({ ...raw(), byteLength: 4 })).rejects.toThrow(/长度/)
    if (globalThis.crypto?.subtle) await expect(verifiedSourceArtifactBytes({ ...raw(), sha256: '0'.repeat(64) })).rejects.toThrow(/完整性/)
  })
  it('精确的 UTF-16 码元快照标明编码，不添加 BOM', () => {
    expect(sourceArtifactDownloadName({ ...raw(), encoding: 'utf-16le-code-units', mimeType: 'text/html' }, 0)).toBe('clipboard-1-original.utf16le.html')
    expect(sourceArtifactDownloadName(raw(), 0)).toBe('clipboard-1-original.rtf')
  })
})