import { updateColumnById } from '../utils/sql-batch.mjs'
import { normalizeMaterialGroupMode } from '../../shared/materialHierarchy.mjs'

/** 在破坏性恢复前校验完整父链，并迭代返回父先于子的顺序；旧库缺模式仍按 direct。 */
export function validateMaterialGroupBackupHierarchy(groups) {
  const byKey = new Map(), children = new Map(), roots = []
  for (const group of groups) {
    if (!group || typeof group !== 'object' || Array.isArray(group) || (group.items !== undefined && !Array.isArray(group.items))) throw new Error('备份素材库结构不正确')
    const key = `${group.backupId ?? group.name ?? ''}`
    if (byKey.has(key)) throw new Error('备份素材库标识重复')
    const mode = normalizeMaterialGroupMode(group.contentMode)
    if (!mode) throw new Error('备份素材库内容模式不正确')
    if (mode === 'modules' && (group.items?.length ?? 0) > 0) throw new Error('模块式素材库不能直接保存素材')
    byKey.set(key, group)
  }
  for (const [key, group] of byKey) {
    if (group.parentGroupBackupId == null) { roots.push(group); continue }
    const parentKey = `${group.parentGroupBackupId}`
    const parent = byKey.get(parentKey)
    if (!parent || parentKey === key || !['modules', 'mixed'].includes(parent.contentMode)) throw new Error('备份素材库父链不正确，存在缺失父库、循环或不支持的父库形式')
    const siblings = children.get(parentKey) ?? []
    siblings.push(group); children.set(parentKey, siblings)
  }
  const ordered = []
  const pending = roots.slice().reverse()
  while (pending.length) {
    const group = pending.pop()
    ordered.push(group)
    const descendants = children.get(`${group.backupId ?? group.name ?? ''}`) ?? []
    for (let index = descendants.length - 1; index >= 0; index--) pending.push(descendants[index])
  }
  if (ordered.length !== groups.length) throw new Error('备份素材库父链存在循环')
  return ordered
}

/** 父 ID 已由拓扑顺序创建，回填仍批量完成；分类沿用旧恢复字段契约，后代继承根库分类。 */
export async function restoreMaterialGroupBackupParents(conn, restoredGroups, groupNameToId) {
  const parents = restoredGroups.filter(({ group }) => group.parentGroupBackupId != null)
  await updateColumnById(conn, { table: 'material_groups', column: 'parent_group_id', preserveUpdatedAt: true,
    entries: parents.map(({ group, groupId }) => [groupId, groupNameToId.get(`${group.parentGroupBackupId}`)]),
  })
  const categoryById = new Map()
  for (const { group, groupId, categoryId } of restoredGroups) {
    categoryById.set(groupId, group.parentGroupBackupId == null ? categoryId : categoryById.get(groupNameToId.get(`${group.parentGroupBackupId}`)) ?? null)
  }
  await updateColumnById(conn, { table: 'material_groups', column: 'category_id', preserveUpdatedAt: true,
    entries: parents.map(({ groupId }) => [groupId, categoryById.get(groupId)]),
  })
}