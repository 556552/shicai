import { chunk, SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'
import { createMaterialGroupIndex, normalizeMaterialGroupMode } from '../../shared/materialHierarchy.mjs'

/** 从有效根库向下展开，孤立节点与循环不会进入候选；同一查询共享窄字段集合。 */
export function usableMaterialGroupSql(alias = 'g', allowArchivedRoot = false) {
  return `${alias}.deleted_at IS NULL AND ${allowArchivedRoot ? `(${alias}.archived = 0 OR ${alias}.parent_group_id IS NULL)` : `${alias}.archived = 0`} AND ${alias}.id IN (WITH RECURSIVE material_hierarchy_available (id, content_mode, archived) AS (
    SELECT id, content_mode, archived FROM material_groups
    WHERE parent_group_id IS NULL AND deleted_at IS NULL ${allowArchivedRoot ? '' : 'AND archived = 0'}
      AND content_mode IN ('direct', 'modules', 'mixed')
    UNION
    SELECT child.id, child.content_mode, child.archived FROM material_groups child
    INNER JOIN material_hierarchy_available parent ON child.parent_group_id = parent.id
    WHERE child.deleted_at IS NULL AND child.archived = 0 AND parent.archived = 0
      AND parent.content_mode IN ('modules', 'mixed') AND child.content_mode IN ('direct', 'modules', 'mixed')
  ) SELECT id FROM material_hierarchy_available)`
}

/** 保留历史函数名供内容读取入口复用；混合库也能直接承载素材。 */
export function materialLeafGroupSql(alias = 'g') {
  return `${usableMaterialGroupSql(alias)} AND ${alias}.content_mode IN ('direct', 'mixed')`
}

/** 原文件沿用归档根库可读的既有规则，后代仍须全部祖先可用。 */
export function materialFileGroupSql(alias = 'g') {
  return `${usableMaterialGroupSql(alias, true)} AND ${alias}.content_mode IN ('direct', 'mixed')`
}

/** UNION 以 ID 去重，也使损坏数据中的环终止；不拼接整条路径或固定业务层数。 */
export function materialGroupDescendantIdsSql(rootSql = '?') {
  return `WITH RECURSIVE material_hierarchy_descendants (id) AS (
    SELECT id FROM material_groups WHERE id = ${rootSql}
    UNION SELECT child.id FROM material_groups child
    INNER JOIN material_hierarchy_descendants parent ON child.parent_group_id = parent.id
  ) SELECT id FROM material_hierarchy_descendants`
}

export async function loadMaterialGroupSubtree(conn, id, { includeDeleted = false, forUpdate = false, columns = 'g.*' } = {}) {
  const [rows] = await conn.execute(`SELECT ${columns} FROM material_groups g
    WHERE g.id IN (${materialGroupDescendantIdsSql()}) ${includeDeleted ? '' : 'AND g.deleted_at IS NULL'}
    ORDER BY g.id${forUpdate ? ' FOR UPDATE' : ''}`, [id])
  return rows
}

export async function assertMaterialLeafGroup(conn, id) {
  const [rows] = await conn.execute(`SELECT g.id FROM material_groups g WHERE g.id = ? AND ${materialLeafGroupSql()}`, [id])
  if (!rows.length) throw new Error('目标素材库不可用；模块式素材库请先选择具体模块')
}

export async function validateMaterialGroupParent(conn, parentGroupId, contentMode = 'direct', groupId = null) {
  if (!normalizeMaterialGroupMode(contentMode)) throw new Error('素材库形式不正确')
  if (parentGroupId === null || parentGroupId === undefined) return null
  const id = Number(parentGroupId)
  if (id === Number(groupId)) throw new Error('素材库不能移动到自身')
  const [rows] = await conn.execute(`SELECT g.id, g.category_id FROM material_groups g
    WHERE g.id = ? AND g.content_mode IN ('modules', 'mixed') AND ${usableMaterialGroupSql()} FOR UPDATE`, [id])
  if (!rows.length) throw new Error('目标父库不存在、不可用或不能包含子素材库')
  if (groupId != null) {
    const [cycle] = await conn.execute(`SELECT id FROM material_groups WHERE id = ? AND id IN (${materialGroupDescendantIdsSql()})`, [id, groupId])
    if (cycle.length) throw new Error('素材库不能移动到自身的子素材库中')
  }
  return rows[0]
}

export { projectMaterialGroupHierarchy } from '../../shared/materialHierarchy.mjs'

/** 单项回收与批量操作撤销共用祖先/同轮删除恢复，保留独立归档/删除，不逐节点查询。 */
export async function restoreMaterialGroupTree(conn, groupIds) {
  const ids = [...new Set((Array.isArray(groupIds) ? groupIds : [groupIds]).map(Number))]
  if (!ids.length) return 0
  const byId = new Map()
  // 旧操作日志可能直接记录整批库；祖先种子仍按既有 SQL 预算分批，重叠祖先只保留一份。
  for (const batch of chunk(ids, SQL_BATCH_SIZE)) {
    const [rows] = await conn.execute(`WITH RECURSIVE material_hierarchy_ancestors (id, parent_group_id) AS (
      SELECT id, parent_group_id FROM material_groups WHERE id IN (${batch.map(() => '?').join(',')})
      UNION SELECT parent.id, parent.parent_group_id FROM material_groups parent
      INNER JOIN material_hierarchy_ancestors child ON parent.id = child.parent_group_id
    ) SELECT g.id, g.parent_group_id, g.content_mode, g.deleted_at FROM material_groups g
      WHERE g.id IN (SELECT id FROM material_hierarchy_ancestors) ORDER BY g.id FOR UPDATE`, batch)
    for (const group of rows) byId.set(Number(group.id), group)
  }
  if (ids.some((id) => !byId.has(id))) throw new Error('素材库不存在')
  const validated = new Set()
  for (const id of ids) {
    const visited = new Set()
    let current = byId.get(id)
    while (current && !validated.has(Number(current.id))) {
      if (visited.has(Number(current.id))) throw new Error('素材库父链存在循环，无法恢复')
      visited.add(Number(current.id))
      if (current.parent_group_id == null) break
      current = byId.get(Number(current.parent_group_id))
      if (!current || !['modules', 'mixed'].includes(current.content_mode)) throw new Error('父素材库不存在或不能包含子素材库，无法恢复')
    }
    for (const visitedId of visited) validated.add(visitedId)
  }
  const seeds = [...byId.values()].filter((group) => group.deleted_at != null).map((group) => Number(group.id))
  if (!seeds.length) return 0
  const restored = new Set(seeds)
  for (const batch of chunk(seeds, SQL_BATCH_SIZE)) {
    const [rows] = await conn.query(`SELECT id FROM material_groups WHERE deleted_at IS NOT NULL AND deleted_with_parent_id IN (${batch.map(() => '?').join(',')}) FOR UPDATE`, batch)
    rows.forEach((row) => restored.add(Number(row.id)))
  }
  let count = 0
  for (const batch of chunk([...restored], SQL_BATCH_SIZE)) {
    const [result] = await conn.query(`UPDATE material_groups SET deleted_at = NULL, deleted_by = NULL, deleted_with_parent_id = NULL
      WHERE deleted_at IS NOT NULL AND id IN (${batch.map(() => '?').join(',')})`, batch)
    count += Number(result.affectedRows ?? 0)
  }
  return count
}

/** 内容写入与模式/层级修改共享库行锁；祖先使用当前读，不能依赖事务较早的快照。 */
export async function lockMaterialContentGroups(conn, ids, { allowArchivedRoot = false } = {}) {
  const targets = [...new Set(ids.map(Number))].sort((left, right) => left - right)
  if (!targets.length) return
  const [rows] = await conn.query(`WITH RECURSIVE material_hierarchy_write_ancestors (id, parent_group_id) AS (
    SELECT id, parent_group_id FROM material_groups WHERE id IN (${targets.map(() => '?').join(',')})
    UNION SELECT parent.id, parent.parent_group_id FROM material_groups parent
    INNER JOIN material_hierarchy_write_ancestors child ON parent.id = child.parent_group_id
  ) SELECT g.id, g.parent_group_id, g.content_mode, g.archived, g.deleted_at FROM material_groups g
    WHERE g.id IN (SELECT id FROM material_hierarchy_write_ancestors) ORDER BY g.id FOR UPDATE`, targets)
  const groups = rows.map((row) => ({ id: Number(row.id), parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id),
    contentMode: row.content_mode, archived: Boolean(Number(row.archived)), deletedAt: row.deleted_at }))
  const index = createMaterialGroupIndex(groups)
  for (const id of targets) {
    const group = index.byId.get(id)
    const available = index.isUsable(id) || (allowArchivedRoot && group?.parentGroupId == null && !group?.deletedAt)
    if (!group || !['direct', 'mixed'].includes(group.contentMode) || !available) throw new Error('目标素材库不可用或不能保存素材，请刷新后重试')
  }
}