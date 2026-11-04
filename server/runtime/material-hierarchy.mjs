/** 模块只允许一层；所有读写入口共用父库可用性，避免归档父库后模块仍能被抽取。 */
export function usableMaterialGroupSql(alias = 'g', allowArchivedRoot = false) {
  return `${alias}.deleted_at IS NULL AND ${allowArchivedRoot ? `(${alias}.archived = 0 OR ${alias}.parent_group_id IS NULL)` : `${alias}.archived = 0`} AND (${alias}.parent_group_id IS NULL OR EXISTS (SELECT 1 FROM material_groups hierarchy_parent WHERE hierarchy_parent.id = ${alias}.parent_group_id AND hierarchy_parent.parent_group_id IS NULL AND hierarchy_parent.content_mode = 'modules' AND hierarchy_parent.deleted_at IS NULL AND hierarchy_parent.archived = 0))`
}

export function materialLeafGroupSql(alias = 'g') {
  return `${usableMaterialGroupSql(alias)} AND ${alias}.content_mode = 'direct'`
}

/** 原文件功能继续允许读取归档的普通根库；模块必须自身与父库均可用。 */
export function materialFileGroupSql(alias = 'g') {
  return `${usableMaterialGroupSql(alias, true)} AND ${alias}.content_mode = 'direct'`
}

export async function assertMaterialLeafGroup(conn, id) {
  const [rows] = await conn.execute(`SELECT g.id FROM material_groups g WHERE g.id = ? AND ${materialLeafGroupSql()}`, [id])
  if (!rows.length) throw new Error('目标素材库不可用；模块式素材库请先选择具体模块')
}

export async function validateMaterialGroupParent(conn, parentGroupId, contentMode = 'direct', groupId = null) {
  if (parentGroupId === null || parentGroupId === undefined) return null
  const id = Number(parentGroupId)
  if (id === Number(groupId)) throw new Error('素材库不能移动到自身')
  if (contentMode !== 'direct') throw new Error('模块式素材库不能作为子模块')
  const [rows] = await conn.execute(`SELECT g.id, g.category_id FROM material_groups g WHERE g.id = ? AND g.parent_group_id IS NULL AND g.content_mode = 'modules' AND ${usableMaterialGroupSql()}`, [id])
  if (!rows.length) throw new Error('目标父库不存在、不可用或不是模块式素材库')
  return rows[0]
}

/** 目录只传元数据；一次建索引聚合模块统计，不为每个父库追加 SQL。 */
export function projectMaterialGroupHierarchy(groups) {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const modules = new Map()
  for (const group of groups) {
    if (group.parentGroupId == null) continue
    const children = modules.get(group.parentGroupId) ?? []
    children.push(group)
    modules.set(group.parentGroupId, children)
  }
  return groups.map((group) => {
    const parent = byId.get(group.parentGroupId)
    const children = modules.get(group.id) ?? []
    const modular = group.contentMode === 'modules'
    return { ...group, categoryId: parent ? parent.categoryId : group.categoryId,
      moduleCount: children.length,
      availableModuleCount: children.filter((child) => child.enabledCount > 0).length,
      aggregateItemCount: modular ? children.reduce((sum, child) => sum + child.itemCount, 0) : group.itemCount,
      aggregateEnabledCount: modular ? children.reduce((sum, child) => sum + (child.enabledCount ?? 0), 0) : (group.enabledCount ?? 0),
    }
  })
}

/** 恢复父库只恢复同轮级联删除的模块，既有单独删除的模块继续留在回收站。 */
export async function restoreMaterialGroupTree(conn, id) {
  const [rows] = await conn.execute('SELECT id, parent_group_id, deleted_at FROM material_groups WHERE id = ?', [id])
  if (!rows.length) throw new Error('素材库不存在')
  const parentId = rows[0].parent_group_id == null ? null : Number(rows[0].parent_group_id)
  if (parentId !== null) {
    const [parents] = await conn.execute('SELECT id, deleted_at FROM material_groups WHERE id = ?', [parentId])
    if (!parents.length) throw new Error('父素材库不存在，无法恢复模块')
    if (parents[0].deleted_at !== null) await restoreMaterialGroupTree(conn, parentId)
  }
  const [result] = await conn.execute(`UPDATE material_groups SET deleted_at = NULL, deleted_by = NULL, deleted_with_parent_id = NULL WHERE deleted_at IS NOT NULL AND (id = ? OR (parent_group_id = ? AND deleted_with_parent_id = ?))`, [id, id, id])
  return Number(result.affectedRows ?? 0)
}