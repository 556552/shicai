import { normalizedBackupDateTime } from '../utils/validation.mjs'
import { chunk, SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'

// 引用重映射和兼容层的更新时间触发器执行完后，按批次还原原始时间；跳过未变化的行。
export async function restoreBackupMaterialTimestamps(conn, backup, { categoryKeyToId, groupNameToId, itemKeyToId }) {
  const categories = (backup.categories ?? []).map((row) => [categoryKeyToId.get(row.backupId ?? row.name), row.updatedAt])
  const groups = backup.groups.map((row) => [groupNameToId.get(row.backupId ?? row.name), row.updatedAt])
  const items = backup.groups.flatMap((group) => (group.items ?? []).map((row, index) => [
    itemKeyToId.get(row.backupId ?? `legacy-${group.name}-${index}`), row.updatedAt,
  ]))
  for (const [table, entries] of [['material_categories', categories], ['material_groups', groups], ['material_items', items]]) {
    const valid = entries.map(([id, value]) => [id, normalizedBackupDateTime(value)]).filter(([id, value]) => id && value)
    for (const batch of chunk(valid, SQL_BATCH_SIZE)) {
      const expression = `CASE id ${batch.map(() => 'WHEN ? THEN ?').join(' ')} ELSE updated_at END`
      const values = batch.flat()
      await conn.execute(
        `UPDATE ${table} SET updated_at = ${expression}
         WHERE id IN (${batch.map(() => '?').join(',')}) AND updated_at <> ${expression}`,
        [...values, ...batch.map(([id]) => id), ...values],
      )
    }
  }
}