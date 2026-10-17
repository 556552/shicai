import { afterEach, describe, expect, it, vi } from 'vitest'
import { withCanonicalSourceText } from '../sourceArtifact'
import { capturePastedClipboard, readCurrentClipboard, type ClipboardCapture } from './clipboardCapture'
import { addClipboardCapture, clipboardCaptureRecord, emptyClipboardState } from './clipboardState'

const rawPart = (mimeType: string, raw: string) => ({ ...withCanonicalSourceText(undefined, raw)!.parts[0], mimeType, role: 'original' as const })
const capture = (id: string, mimeType = 'text/plain', raw = 'same body'): ClipboardCapture => ({
  id, contentHash: id, capturedAt: '2026-10-10T00:00:00.000Z', originalText: raw, title: '标题', text: 'same body', images: [], warnings: [],
  sourceArtifact: { schemaVersion: 1, sourceKind: 'clipboard', captureMode: 'browser-read', capturedAt: '2026-10-10T00:00:00.000Z', primaryMimeType: mimeType,
    parts: [rawPart(mimeType, raw)], files: [] },
})

describe('网页跨格式完整内容归并', () => {
  it('相同完整正文跨浏览器 MIME 合并，保留旧 ID、编辑状态与每种原始工件', () => {
    const state = addClipboardCapture(emptyClipboardState(), capture('plain'))
    state.drafts.plain = { title: '我编辑的标题', text: '我编辑的正文', tags: ['保留'], customFields: { note: '保留字段' }, saveStatus: 'saved' }
    state.records[0].status = 'saved'; state.records[0].materialId = 3; state.session.selectedIds = ['plain']
    const incoming = capture('rich', 'text/html', '<p class="browser-a">same body</p>')
    const next = addClipboardCapture(state, incoming)
    expect(next.records).toHaveLength(1)
    expect(next.records[0]).toMatchObject({ id: 'plain', contentHash: 'plain', status: 'saved', materialId: 3, text: 'same body' })
    expect(next.records[0].sourceArtifact?.parts).toHaveLength(2)
    expect(next.records[0].sourceArtifact?.parts).toEqual([state.records[0].sourceArtifact!.parts[0], incoming.sourceArtifact!.parts[0]])
    expect(next.drafts.plain).toBe(state.drafts.plain)
    expect(next.session.selectedIds).toEqual(['plain'])
    expect(clipboardCaptureRecord(next, incoming)?.id).toBe('plain')
    expect(addClipboardCapture(next, incoming)).toBe(next)
    const styled = addClipboardCapture(next, capture('rich-styled', 'text/html', '<p class="browser-b">same body</p>'))
    expect(styled.records).toHaveLength(1)
    expect(styled.records[0].sourceArtifact?.parts).toHaveLength(3)
  })

  it('只按规范正文与图片字节归并，不吞富格式、图片顺序或不完整输入', () => {
    const state = addClipboardCapture(emptyClipboardState(), capture('first'))
    for (const incoming of [
      { ...capture('rich'), text: '**same body**' },
      { ...capture('partial'), warnings: ['部分正文未读取'] },
      { ...capture('image'), images: [{ fileName: 'x.png', mimeType: 'image/png', dataBase64: 'YWJj' }] },
      { ...capture('unknown'), sourceArtifact: undefined },
    ]) expect(addClipboardCapture(state, incoming).records).toHaveLength(2)
    const image = { fileName: 'a.png', mimeType: 'image/png', dataBase64: 'YWJj' }
    const images = addClipboardCapture(emptyClipboardState(), { ...capture('first-image'), images: [image] })
    const equal = addClipboardCapture(images, { ...capture('same-image', 'text/html'), images: [{ ...image, fileName: 'another-name.png' }] })
    expect(equal.records).toHaveLength(1)
    expect(equal.records[0].images).toEqual([image])
    const different = { ...capture('different-image'), images: [{ ...image, dataBase64: 'ZGVm' }] }
    expect(addClipboardCapture(images, different).records).toHaveLength(2)
    const two = addClipboardCapture(emptyClipboardState(), { ...capture('two'), images: [image, different.images[0]] })
    expect(addClipboardCapture(two, { ...capture('reverse'), images: [different.images[0], image] }).records).toHaveLength(2)
  })

  it('工件或合并后单条 JSON 超限时保留两条，不裁掉任何原件', () => {
    const first = capture('first')
    const incoming = capture('rich', 'text/html', '<p>same body</p>')
    const state = addClipboardCapture(emptyClipboardState(), first)
    const separately = addClipboardCapture(emptyClipboardState(), incoming)
    const bytes = Math.max(...[state, separately].map((entry) => new TextEncoder().encode(JSON.stringify(entry.records[0])).byteLength))
    expect(addClipboardCapture(state, incoming, bytes).records).toHaveLength(2)
    const parts = state.records[0].sourceArtifact!.parts
    for (let index = parts.length; index < 31; index++) parts.push(rawPart(`text/x-${index}`, `${index}`))
    const next = addClipboardCapture(state, incoming)
    expect(next.records).toHaveLength(2)
    expect(next.records.find((record) => record.id === 'first')?.sourceArtifact?.parts).toHaveLength(31)
    expect(next.records.find((record) => record.id === 'rich')?.sourceArtifact?.parts).toEqual(incoming.sourceArtifact?.parts)
  })

  it('来源附件元数据不同也完整保留，不能仅按相同摘要丢掉文件名', () => {
    const first = capture('first')
    const incoming = capture('second', 'text/html')
    first.sourceArtifact!.files = [{ sortOrder: 0, fileName: 'first.png', mimeType: 'image/png', byteLength: 3, lastModified: 10, sha256: 'same' }]
    incoming.sourceArtifact!.files = [{ sortOrder: 0, fileName: 'second.png', mimeType: 'image/png', byteLength: 3, lastModified: 20, sha256: 'same' }]
    const next = addClipboardCapture(addClipboardCapture(emptyClipboardState(), first), incoming)
    expect(next.records).toHaveLength(1)
    expect(next.records[0].sourceArtifact?.files.map((file) => [file.fileName, file.lastModified])).toEqual([['first.png', 10], ['second.png', 20]])
  })
})

const collisionHash = 'clipboard-37603538-55'
const collisionTexts = ['audit-9da05d1d5675759c', 'audit-09ef95099297dd6e']
const pasted = (plain: string) => ({ types: ['text/plain', 'text/html'], files: [], items: [], getData: (type: string) => type === 'text/plain' ? plain : '' }) as unknown as DataTransfer

afterEach(() => vi.unstubAllGlobals())

describe('无 WebCrypto 的弱摘要身份边界', () => {
  it.each([false, true])('WebCrypto 缺失或失败 %s：真实碰撞保留两段原文和旧编辑，重复读取找到正确记录', async (rejectDigest) => {
    vi.stubGlobal('crypto', rejectDigest ? { subtle: { digest: vi.fn().mockRejectedValue(new Error('受限环境')) } } : {})
    const first = (await capturePastedClipboard(pasted(collisionTexts[0]), { inlineRemoteImages: false }))!
    const second = (await readCurrentClipboard({ readText: vi.fn(), read: vi.fn().mockResolvedValue([{
      types: ['text/plain', 'text/html'], getType: (type: string) => Promise.resolve(new Blob([type === 'text/plain' ? collisionTexts[1] : ''], { type })),
    }]) }, { inlineRemoteImages: false }))!
    expect(first.contentHash).toBe(collisionHash)
    expect(second.contentHash).toBe(collisionHash)
    const before = addClipboardCapture(emptyClipboardState(), first)
    before.drafts[first.id] = { title: '用户标题', text: '用户编辑', tags: ['保留'], customFields: { note: '字段' } }
    before.session.selectedIds = [first.id]
    const incoming = JSON.stringify(second)
    const next = addClipboardCapture(before, second)
    expect(next.records).toHaveLength(2)
    const added = next.records.find((record) => record.plainText === collisionTexts[1])!
    expect(added.id).not.toBe(first.id)
    expect(clipboardCaptureRecord(next, second, before)?.id).toBe(added.id)
    expect(clipboardCaptureRecord(next, first)?.id).toBe(first.id)
    expect(next.drafts[first.id]).toBe(before.drafts[first.id])
    expect(next.session.selectedIds).toEqual([first.id])
    expect(JSON.stringify(second)).toBe(incoming)
    expect(addClipboardCapture(next, first)).toBe(next)
    expect(addClipboardCapture(next, second)).toBe(next)
  })

  it('没有完整原件或部分媒体未读出时不凭弱摘要合并，before准确定位本次新增 ID', () => {
    const full = capture(collisionHash)
    const before = addClipboardCapture(emptyClipboardState(), full)
    for (const incoming of [
      { ...full, sourceArtifact: undefined },
      { ...full, warnings: ['部分剪贴板内容未能读取，已保留可识别部分'] },
      { ...full, images: [], sourceArtifact: { ...full.sourceArtifact!, files: [{ sortOrder: 0, fileName: '未读出的图.png', mimeType: 'image/png', byteLength: 3, lastModified: 1, sha256: '' }] } },
    ]) {
      const next = addClipboardCapture(before, incoming)
      expect(next.records).toHaveLength(2)
      const added = next.records.find((record) => record.id !== collisionHash)!
      expect(clipboardCaptureRecord(next, incoming, before)?.id).toBe(added.id)
      expect(clipboardCaptureRecord(next, incoming)?.id).not.toBe(collisionHash)
      expect(next.records.find((record) => record.id === collisionHash)).toBe(before.records[0])
    }
  })

  it('旧记录局部失败但正文等价时，本次完整输入定位到新独立记录', () => {
    const incoming = capture(collisionHash)
    const before = addClipboardCapture(emptyClipboardState(), { ...incoming, warnings: ['部分正文未读取'] })
    const next = addClipboardCapture(before, incoming)
    expect(next.records).toHaveLength(2)
    const identified = clipboardCaptureRecord(next, incoming, before)!
    expect(identified.id).not.toBe(before.records[0].id)
    expect(identified.warnings).toEqual([])
    expect(clipboardCaptureRecord(next, incoming)?.id).toBe(identified.id)
  })

  it('完整原始快照仅远程落图失败时，弱摘要仍允许验证后的正文恢复', () => {
    const from = '![图](https://example.test/image.png)'
    const to = '![图](data:image/png;base64,YWJj)'
    const first = { ...capture(collisionHash, 'text/plain', from), text: from, warnings: ['部分图片未能落地，仍保留原始链接；链接失效后可能无法显示'] }
    const before = addClipboardCapture(emptyClipboardState(), first)
    const incoming = { ...first, text: to, warnings: [], imageReplacements: [{ from, to }] }
    const next = addClipboardCapture(before, incoming)
    expect(next.records).toHaveLength(1)
    expect(next.records[0].text).toBe(to)
    expect(next.drafts[first.id].text).toBe(to)
    expect(next.records[0].warnings).toEqual([])
  })

  it('同名同大小图片的真实字节不同不视为相同原件，完整重复仍去重', () => {
    const first = capture(collisionHash)
    first.images = [{ fileName: 'same.png', mimeType: 'image/png', dataBase64: 'YWJj' }]
    first.sourceArtifact!.files = [{ sortOrder: 0, fileName: 'same.png', mimeType: 'image/png', byteLength: 3, lastModified: 1, sha256: '' }]
    const before = addClipboardCapture(emptyClipboardState(), first)
    expect(addClipboardCapture(before, structuredClone(first))).toBe(before)
    const incoming = structuredClone(first)
    incoming.images[0].dataBase64 = 'ZGVm'
    const next = addClipboardCapture(before, incoming)
    expect(next.records).toHaveLength(2)
    expect(next.records.find((record) => record.id === collisionHash)?.images[0].dataBase64).toBe('YWJj')
    expect(clipboardCaptureRecord(next, incoming, before)?.images[0].dataBase64).toBe('ZGVm')
  })

  it('相同纯文本但 HTML 或原始项目顺序不同也不能按弱摘要忽略', () => {
    const first = capture(collisionHash)
    first.sourceArtifact!.parts.push(rawPart('text/html', '<strong>same body</strong>'))
    const before = addClipboardCapture(emptyClipboardState(), first)
    for (const parts of [
      [first.sourceArtifact!.parts[0], rawPart('text/html', '<em>same body</em>')],
      [...first.sourceArtifact!.parts].reverse(),
    ]) {
      const incoming = { ...first, sourceArtifact: { ...first.sourceArtifact!, parts } }
      const next = addClipboardCapture(before, incoming)
      expect(next.records).toHaveLength(2)
      expect(clipboardCaptureRecord(next, incoming, before)?.sourceArtifact?.parts).toEqual(parts)
    }
  })

  it('弱摘要独立记录超出单条容量时原子拒绝，不改旧记录、编辑或选择', async () => {
    vi.stubGlobal('crypto', {})
    const first = (await capturePastedClipboard(pasted(collisionTexts[0]), { inlineRemoteImages: false }))!
    const second = (await capturePastedClipboard(pasted(collisionTexts[1]), { inlineRemoteImages: false }))!
    const before = addClipboardCapture(emptyClipboardState(), first)
    before.drafts[first.id].text = '保留编辑'; before.session.selectedIds = [first.id]
    const snapshot = JSON.stringify(before)
    const bytes = new TextEncoder().encode(JSON.stringify(before.records[0])).byteLength
    expect(() => addClipboardCapture(before, second, bytes)).toThrow(/当前内容未收录/)
    expect(JSON.stringify(before)).toBe(snapshot)
  })

  it('SHA-256 同摘要补媒体路径保持不变，不按弱摘要规则拒绝恢复', () => {
    const first = capture('a'.repeat(64))
    first.warnings = ['图片「恢复.png」读取失败，未导入']
    const before = addClipboardCapture(emptyClipboardState(), first)
    before.drafts[first.id].text = '已编辑正文'
    const next = addClipboardCapture(before, { ...first, images: [{ fileName: '恢复.png', mimeType: 'image/png', dataBase64: 'YWJj' }], warnings: [] })
    expect(next.records).toHaveLength(1)
    expect(next.records[0].id).toBe(first.id)
    expect(next.records[0].images).toHaveLength(1)
    expect(next.records[0].warnings).toEqual([])
    expect(next.drafts[first.id].text).toBe('已编辑正文')
  })
})