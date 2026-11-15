import { createMaterialGroupIndex, materialHierarchySourceCandidates, materialHierarchySourceTarget, resolveMaterialHierarchySelection } from '../../shared/materialHierarchy.mjs'
import { createHash } from 'node:crypto'
import { normalizeGroupDisplayConfig } from './app-data.mjs'
import { projectMaterialGroupHierarchy, usableMaterialGroupSql } from './material-hierarchy.mjs'
import { MAX_RANDOM_CANDIDATE_ITEMS } from './config.mjs'

/** 分类全量素材与节点抽取使用相同子树解析；null 始终只表示未分类。 */
export async function resolveGenerationCategoryIds(conn, categoryId, includeDescendants = true) {
  if (categoryId == null) return null
  const id = Number(categoryId)
  const [rows] = await conn.query('SELECT id, parent_id FROM material_categories')
  if (!rows.some((row) => Number(row.id) === id)) return []
  if (!includeDescendants) return [id]
  const children = new Map()
  for (const row of rows) {
    const key = row.parent_id == null ? null : Number(row.parent_id)
    const siblings = children.get(key) ?? []
    siblings.push(Number(row.id)); children.set(key, siblings)
  }
  const ids = [], seen = new Set(), stack = [id]
  while (stack.length) {
    const current = stack.pop()
    if (seen.has(current)) throw new Error('分类层级存在循环，无法安全生成')
    seen.add(current); ids.push(current); stack.push(...(children.get(current) ?? []))
  }
  return ids.sort((left, right) => left - right)
}

async function loadNodeCandidates(conn, payload) {
  // 分类与库节点复用一份有界目录，不按勾选项逐次查询。
  const needsCategories = payload.source?.kind === 'categories' || payload.source?.kind === 'category' && payload.source.categoryId != null
  const [categoryRows] = needsCategories ? await conn.query(`SELECT id, name, parent_id, sort_order, created_at, updated_at FROM material_categories ORDER BY id LIMIT ${MAX_RANDOM_CANDIDATE_ITEMS + 1}`) : [[]]
  if (categoryRows.length > MAX_RANDOM_CANDIDATE_ITEMS) throw new Error('分类目录超过随机候选预算，请缩小目录规模')
  const categories = categoryRows.map((row) => ({ id: Number(row.id), name: row.name, parentId: row.parent_id == null ? null : Number(row.parent_id), sortOrder: Number(row.sort_order ?? 0), createdAt: row.created_at, updatedAt: row.updated_at }))
  if (materialHierarchySourceTarget(payload.source) !== payload.target) throw new Error('节点类型与生成范围不匹配')
  const [rows] = payload.target === 'category' ? [[]] : await conn.query(`SELECT g.id, g.name, g.category_id, g.parent_group_id, g.content_mode,
      g.sort_order, g.created_at, g.updated_at, COALESCE(i.item_count, 0) AS item_count,
      COALESCE(i.enabled_count, 0) AS enabled_count
    FROM material_groups g
    LEFT JOIN (SELECT group_id, COUNT(*) AS item_count, SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS enabled_count
      FROM material_items WHERE deleted_at IS NULL GROUP BY group_id) i ON i.group_id = g.id
    WHERE ${usableMaterialGroupSql('g')} ORDER BY g.id LIMIT ${MAX_RANDOM_CANDIDATE_ITEMS + 1}`)
  if (rows.length > MAX_RANDOM_CANDIDATE_ITEMS) throw new Error('素材库目录超过随机候选预算，请缩小目录规模')
  const groups = projectMaterialGroupHierarchy(rows.map((row) => ({
    id: Number(row.id), name: row.name, categoryId: row.category_id == null ? null : Number(row.category_id),
    parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id), contentMode: row.content_mode ?? 'direct',
    sortOrder: Number(row.sort_order ?? 0), displayConfig: normalizeGroupDisplayConfig({}),
    createdAt: row.created_at, updatedAt: row.updated_at, itemCount: Number(row.item_count), enabledCount: Number(row.enabled_count),
  })))
  let candidates = materialHierarchySourceCandidates(groups, categories, payload.source)
  const selection = resolveMaterialHierarchySelection(candidates, payload.candidateIds, payload.target)
  if (selection.unavailableIds.length) {
    throw new Error(payload.target === 'category' ? '指定节点中包含不属于当前范围或已不可用的分类，请重新选择' : payload.target === 'library'
      ? '指定节点中包含不属于当前范围或已不可用的素材库，请重新选择'
      : '指定节点中包含不属于当前范围或没有可用素材的素材库，请重新选择')
  }
  candidates = selection.nodes
  if (!candidates.length) throw new Error(payload.target === 'category' ? '请至少选择一个可用分类' : payload.target === 'module' ? '当前素材库没有可用模块，请先添加模块和素材' : '当前分类没有可用素材库')
  // 分类抽库的候选取决于库结构。素材数量变化不影响抽库，结果可使用重读时的数量。
  const tree = createMaterialGroupIndex(groups)
  const originPath = payload.source.kind === 'library' ? tree.pathIds(payload.source.groupId) : []
  const signature = createHash('sha256').update(JSON.stringify([originPath, candidates.map((group) => [
    group.nodeKind, group.id, group.parentId, group.parentGroupId, group.categoryId, group.contentMode,
    ...(payload.target !== 'module' ? [group.name] : [group.aggregateEnabledCount, group.updatedAt]),
  ])])).digest('hex').slice(0, 24)
  return { candidates, signature }
}

/** 节点只复用抽样核心，不进入素材历史、随机统计或自动学习卡链路。 */
export function createMaterialNodeSelection({ withReadConn, generate }) {
  return async (payload) => {
    const prepared = await withReadConn((conn) => loadNodeCandidates(conn, payload))
    const result = await generate({
      count: payload.count, allowRepeat: payload.allowRepeat === true, seed: payload.seed?.trim() || undefined,
      weightMode: 'equal', engine: 'server',
    }, prepared.candidates.map((node) => ({ id: node.id, value: node.name, weight: 1, uniqueKey: `${payload.target}:${node.id}`, item: node })), {})
    const current = await withReadConn((conn) => loadNodeCandidates(conn, payload))
    if (current.signature !== prepared.signature) throw Object.assign(new Error('生成期间素材库结构已变化，请重新抽取'), { statusCode: 409, code: 'RANDOM_SOURCE_CHANGED' })
    const currentById = payload.target !== 'module' ? new Map(current.candidates.map((group) => [group.id, group])) : null
    const nodes = result.selections.map((selection) => currentById?.get(selection.id) ?? selection.item)
    return { nodes, meta: { ...result.meta, target: payload.target, sourceSignature: prepared.signature }, diagnostics: result.diagnostics }
  }
}