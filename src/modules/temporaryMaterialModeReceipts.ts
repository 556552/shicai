import type { MaterialGroup } from './appSupport'

export type TemporaryMaterialModeReceipt = { group: MaterialGroup; sourceGroups: readonly MaterialGroup[] }

/** 回执只补足收到时的旧快照；下一份权威目录无论模式相同与否都接管，避免覆盖其他客户端的后续修改。 */
export function reconcileTemporaryMaterialModeReceipts(groups: MaterialGroup[], receipts: ReadonlyMap<number, TemporaryMaterialModeReceipt>, sourceGroups: readonly MaterialGroup[] = groups) {
  const current = new Map([...receipts].filter(([, receipt]) => receipt.sourceGroups === sourceGroups))
  return {
    receipts: current.size === receipts.size ? receipts : current,
    groups: groups.map((group) => current.has(group.id) ? { ...group, contentMode: current.get(group.id)!.group.contentMode } : group),
  }
}