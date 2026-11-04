import { updateColumnById } from '../utils/sql-batch.mjs'

/** 在破坏性恢复事务前校验父链；旧备份缺字段时仍是原有普通素材库。 */
export function validateMaterialGroupBackupHierarchy(groups) {
  const byKey = new Map()
  for (const group of groups) {
    if (!group || typeof group !== 'object' || Array.isArray(group) || (group.items !== undefined && !Array.isArray(group.items))) throw new Error('备份素材库结构不正确')
    const key = `${group.backupId ?? group.name ?? ''}`
    if (byKey.has(key)) throw new Error('备份素材库标识重复')
    if (group.contentMode !== undefined && !['direct', 'modules'].includes(group.contentMode)) throw new Error('备份素材库内容模式不正确')
    if (group.contentMode === 'modules' && (group.items?.length ?? 0) > 0) throw new Error('模块式素材库不能直接保存素材')
    byKey.set(key, group)
  }
  for (const [key, group] of byKey) {
    if (group.parentGroupBackupId == null) continue
    const parentKey = `${group.parentGroupBackupId}`
    const parent = byKey.get(parentKey)
    if (!parent || parentKey === key || parent.parentGroupBackupId != null
      || parent.contentMode !== 'modules' || (group.contentMode ?? 'direct') !== 'direct') throw new Error('备份模块父链不正确，存在缺失父库、循环或不支持的嵌套')
  }
}

/** 两遍恢复父关系，批量回填分类且保留原时间戳。 */
export async function restoreMaterialGroupBackupParents(conn, restoredGroups, groupNameToId) {
  const parents = restoredGroups.filter(({ group }) => group.parentGroupBackupId != null)
  await updateColumnById(conn, { table: 'material_groups', column: 'parent_group_id', preserveUpdatedAt: true,
    entries: parents.map(({ group, groupId }) => [groupId, groupNameToId.get(`${group.parentGroupBackupId}`)]),
  })
  const restoredById = new Map(restoredGroups.map((group) => [group.groupId, group]))
  await updateColumnById(conn, { table: 'material_groups', column: 'category_id', preserveUpdatedAt: true,
    entries: parents.map(({ group, groupId }) => [groupId, restoredById.get(groupNameToId.get(`${group.parentGroupBackupId}`)).categoryId]),
  })
}