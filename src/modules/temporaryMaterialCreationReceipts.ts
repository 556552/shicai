export type TemporaryMaterialCreationReceipt<T> = { record: T; sourceRecords: readonly T[] }

/** 新建回执只填补尚未刷新的目录；下一份权威列表接管，不能把已删除或归档的位置补回来。 */
export function reconcileTemporaryMaterialCreationReceipts<T extends { id: number }>(records: T[], receipts: readonly TemporaryMaterialCreationReceipt<T>[], sourceRecords: readonly T[] = records) {
  const known = new Set(records.map((record) => record.id))
  const pending = receipts.filter((receipt) => receipt.sourceRecords === sourceRecords && !known.has(receipt.record.id))
  return {
    receipts: pending.length === receipts.length ? receipts : pending,
    records: pending.length ? [...records, ...pending.map((receipt) => receipt.record)] : records,
  }
}