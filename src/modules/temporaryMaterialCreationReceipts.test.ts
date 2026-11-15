import { expect, it } from 'vitest'
import { reconcileTemporaryMaterialCreationReceipts } from './temporaryMaterialCreationReceipts'

for (const kind of ['category', 'library']) {
  it(`keeps a ${kind} creation receipt while refresh fails, then accepts a moved or removed authoritative location`, () => {
    const before = [{ id: 1, name: '原位置', parentId: null as number | null }]
    const created = { id: 2, name: '新位置', parentId: 1 }
    const receipts = [{ record: created, sourceRecords: before }]
    // 刷新失败没有新快照，仍可选中刚创建的位置继续操作。
    const waiting = reconcileTemporaryMaterialCreationReceipts(before, receipts)
    expect(waiting.records).toEqual([...before, created])
    expect(waiting.receipts).toBe(receipts)
    // 排序层可能重建数组，但刷新仍失败；不能把显示数组变化当成权威目录更新。
    const resorted = [...before].reverse()
    const reordered = reconcileTemporaryMaterialCreationReceipts(resorted, receipts, before)
    expect(reordered.receipts).toBe(receipts)
    expect(reordered.records).toEqual([...resorted, created])
    // 首次权威目录已包含另一次移动，不能显示创建时的旧父位置。
    const moved = [...before, { ...created, parentId: null }]
    const authoritative = reconcileTemporaryMaterialCreationReceipts(moved, receipts)
    expect(authoritative.records).toBe(moved)
    expect(authoritative.receipts).toEqual([])
    // 首次成功刷新已移除该节点，也必须丢弃占位，无须曾经在目录中见过它。
    const removed = [...before]
    expect(reconcileTemporaryMaterialCreationReceipts(removed, receipts)).toEqual({ records: removed, receipts: [] })
  })
}