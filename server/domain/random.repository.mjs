import { createMaterialGroupIndex, materialContentGroupIds } from '../../shared/materialHierarchy.mjs'
import { isMaterialGenerationPathUsable } from '../../shared/materialGenerationPath.mjs'
import { loadSmartViewItems, loadSmartViewRow, mapSmartView, smartViewWhereClause } from '../runtime/smart-views.mjs'
import { normalizeMaterialFieldSchema } from '../../shared/customFields.mjs'
import { cachedRandomCandidateBundle, discardRandomCandidateBundle, randomCandidateDataVersion } from '../runtime/random-candidate-cache.mjs'
import { createMaterialNodeSelection, resolveGenerationCategoryIds } from '../runtime/material-node-random.mjs'
import { materialLeafGroupSql, usableMaterialGroupSql } from '../runtime/material-hierarchy.mjs'
import { SQL_BATCH_SIZE, chunk } from '../utils/sql-batch.mjs'
import { MATERIAL_COLLECTION_LIMITS, RANDOM_CANDIDATE_MAX_BYTES, RANDOM_FILTER_DIGEST, materialCollectionRowBytes, loadBoundedRandomCandidates } from '../runtime/material-collection.mjs'
import { MAX_RANDOM_CANDIDATE_ITEMS } from '../runtime/config.mjs'
import { mapMaterialItem } from '../runtime/material-helpers.mjs'

const RESULT_ASSET_ROW_BYTES = `512 + ${['source_meta_json', 'file_name', 'mime_type', 'content_hash', 'thumbnail_path'].map((column) => `COALESCE(OCTET_LENGTH(${column}), 0)`).join(' + ')}`

// 仅将小批附件描述随抽取结果返回。先读长度再读正文，图集增长时也不能突破回包预算。
async function selectedAssetGroups(conn, items, mapAsset) {
  const mediaItems = [...new Map(items.filter((item) => item.assetCount > 0).map((item) => [item.id, item])).values()]
  if (!mediaItems.length || mediaItems.reduce((sum, item) => sum + item.assetCount, 0) > SQL_BATCH_SIZE) return undefined
  const ids = mediaItems.map((item) => item.id)
  const [narrow] = await conn.query(
    `SELECT id, ${RESULT_ASSET_ROW_BYTES} AS row_bytes FROM material_assets
     WHERE item_id IN (${ids.map(() => '?').join(',')}) ORDER BY id LIMIT ${SQL_BATCH_SIZE + 1}`, ids,
  )
  if (narrow.length > SQL_BATCH_SIZE || narrow.reduce((sum, row) => sum + Number(row.row_bytes), 0) > MATERIAL_COLLECTION_LIMITS.pageBytes) return undefined
  const [rows] = narrow.length ? await conn.query(
    `SELECT id, item_id, file_name, mime_type, file_size, content_hash, source_meta_json, thumbnail_path, thumbnail_size, sort_order
     FROM material_assets WHERE id IN (${narrow.map(() => '?').join(',')})
       AND item_id IN (${ids.map(() => '?').join(',')})
       AND ${RESULT_ASSET_ROW_BYTES} <= CASE id ${narrow.map(() => 'WHEN ? THEN ?').join(' ')} ELSE 0 END
     ORDER BY item_id, sort_order, id`, [...narrow.map((row) => row.id), ...ids, ...narrow.flatMap((row) => [row.id, row.row_bytes])],
  ) : [[]]
  if (rows.length !== narrow.length) return undefined
  const groups = Object.fromEntries(ids.map((id) => [id, []]))
  for (const row of rows) groups[row.item_id].push(mapAsset(row, 'material'))
  return groups
}

export function createRandomRepository(ctx) {
  const {
    clearRandomStatsRows,
    generateRandomSelection,
    generateRandomSelectionAsync,
    loadItems,
    loadItemsByIds,
    loadItemsForGroups,
    loadRandomItemStats,
    loadRandomStatsRows,
    loadSettings,
    materialRandomCandidates,
    normalizeRandomPreviousPayload,
    normalizeRandomRulePayload,
    withConfiguredConn,
    withConfiguredReadConn,
  } = ctx

  const withReadConn = withConfiguredReadConn ?? withConfiguredConn
  // 同步引擎的第五个参数是抽样池缓存，只有 Worker 入口接受传输选项。
  const draw = generateRandomSelectionAsync ?? ((rule, candidates, previous, bundle) =>
    generateRandomSelection(rule, candidates, previous, bundle))

  // 默认库也是生成范围的一部分，首读和提交前使用相同的解析逻辑。
  async function resolveSource(conn, payload) {
    const source = await resolveRequestedSource(conn, payload)
    if (!source.multi && !(source.groupId > 0)) source.groupId = (await loadSettings(conn)).defaultGroupId
    return source
  }

  const selectNodes = createMaterialNodeSelection({ withReadConn, generate: generateRandomSelectionAsync ?? generateRandomSelection })
  const randomCommands = {
    async generate_material_node_selection(payload) {
      return selectNodes(payload)
    },
    async generate_random_selection(payload = {}) {
      if (!payload || typeof payload !== 'object') payload = {}
      const rule = normalizeRandomRulePayload(payload.rule)
      const selection = payload.source?.itemSelection
      if (selection?.mode === 'selected') {
        const selected = normalizedGroupIds(selection.itemIds)
        const existing = rule.filters?.itemIds
        rule.filters = { ...rule.filters, itemIds: existing == null ? selected : selected.filter((id) => existing.includes(id)) }
      }
      if (Array.isArray(payload.candidates) && payload.candidates.length) {
        const result = await draw(
          rule,
          payload.candidates,
          normalizeRandomPreviousPayload(payload.previous), undefined, Boolean(payload.compact),
        )
        return payload.compact ? compactRandomSelectionResult(result) : result
      }

      const prepared = await withReadConn(async (conn) => {
        const requestedSource = await resolveSource(conn, payload)
        await validateSelectionPath(conn, payload.source?.selectionPath, requestedSource, payload.source)
        const requestedGroupIds = requestedSource.groupIds
        const requestedGroupId = requestedSource.groupId
        let candidateKey
        let loadCandidateItems
        let resolvedGroupId = null
        if (requestedSource.smartViewId) {
          const smartViewRule = requestedSource.smartViewRule
          candidateKey = `smart-view:${requestedSource.smartViewId}:${JSON.stringify(smartViewRule)}`
          loadCandidateItems = () => loadSmartViewItems(conn, smartViewRule, { randomCandidate: true })
        } else if (requestedSource.multi) {
          const sourceGroupIds = [...new Set(requestedGroupIds)].sort((left, right) => left - right)
          candidateKey = `groups:${sourceGroupIds.join(',')}`
          loadCandidateItems = () => sourceGroupIds.length
            ? loadItemsForGroups(conn, sourceGroupIds, { randomCandidate: true })
            : []
        } else {
          const groupId = requestedGroupId
          resolvedGroupId = groupId
          candidateKey = `group:${groupId}`
          loadCandidateItems = () => loadItems(conn, groupId, { randomCandidate: true })
        }
        // 指定素材先按 ID 收窄数据库读取，不能先扫完整大库再在引擎中过滤。
        const selectedIds = rule.filters?.itemIds
        if (Array.isArray(selectedIds)) {
          const ids = normalizedGroupIds(selectedIds)
          if (!ids.length) throw new Error('请至少选择一条可用素材')
          candidateKey += `:items:${ids.slice().sort((a, b) => a - b).join(',')}`
          if (requestedSource.smartViewId) {
            const original = loadCandidateItems
            const selected = new Set(ids)
            loadCandidateItems = async () => {
              const items = (await original()).filter((item) => selected.has(Number(item.id)))
              if (items.length !== ids.length) throw new Error('已选素材不再全部属于当前智能集合，请重新选择')
              return items
            }
          } else {
            const sourceIds = requestedSource.multi ? requestedGroupIds : [resolvedGroupId]
            loadCandidateItems = () => loadSelectedCandidateItems(conn, ids, sourceIds)
          }
        }
        // 数据库指纹使每个服务实例共享同一失效边界，不依赖本进程 SSE。
        const version = await randomCandidateDataVersion(conn)
        candidateKey = `${version}:${candidateKey}`
        // 关系、时间和统计条件可能独立变化，仅复核已抽中的 ID 无法发现新增成员。
        const dynamic = requestedSource.smartViewRule?.conditions.some(({ field }) =>
          !['weight', 'tags', 'favorite', 'source', 'item_type'].includes(field))
        const loadBundle = async () => {
          const items = await loadCandidateItems()
          const groupIds = [...new Set(items.map((item) => Number(item.groupId)).filter(Boolean))]
          const schemas = new Map()
          if (groupIds.length) {
            const [rows] = await conn.query(
              `SELECT id, field_schema_json FROM material_groups WHERE id IN (${groupIds.map(() => '?').join(',')}) AND deleted_at IS NULL`,
              groupIds,
            )
            for (const row of rows) {
              let value
              try { value = JSON.parse(row.field_schema_json || '{}') } catch { value = {} }
              const schema = normalizeMaterialFieldSchema(value)
              if (schema.fields.some((field) => field.type === 'formula')) schemas.set(Number(row.id), schema)
            }
          }
          // 缓存原始候选，筛选用的公式在释放数据库连接后按本轮规则求值。
          const candidates = materialRandomCandidates(items, undefined, { includeItem: false })
          // 仅在构建候选池时建立命中索引，不随每次抽样扫描整库或发给 Worker。
          const byId = new Map()
          for (const [index, candidate] of candidates.entries()) {
            byId.set(candidate.id, { candidate, revision: items[index].revision, filterDigest: items[index].filterDigest })
          }
          return { bundle: { candidates, schemas }, byId }
        }
        const { bundle, byId } = dynamic ? await loadBundle() : await cachedRandomCandidateBundle(candidateKey, loadBundle, {
          estimateBytes: ({ bundle }) => estimateCandidateBundleBytes(bundle) + bundle.candidates.length * 160,
        })
        const { candidates } = bundle
        // 历史查询使用命中素材库，来源快照保留原值供生成后复核。
        const previous = normalizeRandomPreviousPayload(payload.previous)
        const recentItemIds = await loadRecentHistoryItemIds(conn, {
          groupId: resolvedGroupId,
          groupIds: requestedSource.smartViewId ? [...new Set(candidates.map((item) => item.groupId))] : requestedGroupIds,
          limit: payload.recentHistoryLimit,
          candidates,
        })
        if (recentItemIds.length) {
          previous.selectedItemIds = [...new Set([...(previous.selectedItemIds ?? []), ...recentItemIds])]
          // 历史按 ID 保存；同步内容键，让按内容排除也能覆盖同内容的其他素材。
          const recentIds = new Set(recentItemIds)
          const recentUniqueKeys = candidates.filter((item) => recentIds.has(Number(item.id))).map((item) => item.uniqueKey)
          previous.selectedUniqueKeys = [...new Set([...(previous.selectedUniqueKeys ?? []), ...recentUniqueKeys])]
        }
        // 公平统计每轮读取最新值；素材和字段 schema 仍复用缓存，保存历史不会再让大候选集失效。
        previous.statsByItemId = rule.fairness?.enabled && rule.fairness.mode !== 'off'
          ? await loadRandomItemStats(conn, candidates.map((item) => item.id))
          : {}
        return { bundle, byId, candidateKey, previous, version, requestedSource }
      })
      // Worker 等待期间不持有数据库租约，尤其不能阻塞 SQLite 的唯一写连接。
      const result = await draw(rule, prepared.bundle.candidates, prepared.previous, prepared.bundle, Boolean(payload.compact))
      const { items: selectedItems, assetsByItem } = await withReadConn(async (conn) => {
        const ids = [...new Set(result.itemIds.map(Number))]
        const items = payload.compact ? [] : await loadItemsByIds(conn, ids)
        const assetsByItem = payload.includeResultAssets === true
          ? await selectedAssetGroups(conn, items, ctx.mediaAssetFromRow)
          : undefined
        // 读取正文后再校验，释放租约后发生的恢复、切库或编辑不能混入旧候选。
        const currentSource = await resolveSource(conn, payload)
        await validateSelectionPath(conn, payload.source?.selectionPath, currentSource, payload.source)
        if (JSON.stringify(currentSource) !== JSON.stringify(prepared.requestedSource)
          || (!payload.compact && (items.length !== ids.length || items.some((item) =>
            !item.enabled || item.value !== prepared.byId.get(item.id)?.candidate.value)))
          || !await validDrawItems(conn, ids, prepared.byId, currentSource.smartViewRule)
          || await randomCandidateDataVersion(conn) !== prepared.version) {
          discardRandomCandidateBundle(prepared.candidateKey)
          throw Object.assign(new Error('生成期间素材已变化，请重新生成'), { statusCode: 409, code: 'RANDOM_SOURCE_CHANGED' })
        }
        return { items, assetsByItem }
      })
      if (payload.compact) return compactRandomSelectionResult(result)
      const selectedById = new Map(selectedItems.map((item) => [Number(item.id), item]))
      return {
        ...result,
        ...(assetsByItem ? { assetsByItem } : {}),
        selections: result.selections.map((selection) => ({
          ...selection,
          item: selectedById.get(Number(selection.id)),
        })),
      }
    },

    async load_random_stats(payload) {
      // 中文注释：按候选 ID 返回窄统计映射，不受展示页千条上限影响，也不重复传输素材正文。
      if (Array.isArray(payload?.itemIds)) return withReadConn((conn) => loadRandomItemStats(conn, payload.itemIds))
      return withConfiguredConn((conn) => loadRandomStatsRows(conn, payload))
    },

    async clear_random_stats(payload) {
      return withConfiguredConn((conn) => clearRandomStatsRows(conn, payload))
    },
  }

  return {
    ...randomCommands,
  }
}

// MAX(updated_at) 无法区分同秒变更。只复核命中 ID，包括紧凑结果和智能集合的动态条件。
async function validDrawItems(conn, ids, byId, smartRule) {
  const where = smartRule ? smartViewWhereClause(smartRule) : {
    sql: `i.enabled = 1 AND i.deleted_at IS NULL AND EXISTS (
      SELECT 1 FROM material_groups g WHERE g.id = i.group_id AND ${materialLeafGroupSql('g')})`,
    params: [],
  }
  const joins = smartRule ? `LEFT JOIN random_item_stats rs ON rs.item_id = i.id
    LEFT JOIN random_group_stats rgs ON rgs.group_id = i.group_id` : ''
  for (const batch of chunk(ids, SQL_BATCH_SIZE)) {
    const [rows] = await conn.query(`SELECT i.id, i.group_id, i.revision, i.content_hash, ${RANDOM_FILTER_DIGEST} AS filter_digest FROM material_items i ${joins}
      WHERE i.id IN (${batch.map(() => '?').join(',')}) AND ${where.sql}`, [...batch, ...where.params])
    if (rows.length !== batch.length) return false
    for (const row of rows) {
      const original = byId.get(Number(row.id))
      if (!original || original.candidate.groupId !== Number(row.group_id)
        || (original.filterDigest != null && original.filterDigest !== row.filter_digest)
        || (original.revision != null && original.revision !== Number(row.revision))
        || (row.content_hash && row.content_hash !== original.candidate.uniqueKey)) return false
    }
  }
  return true
}

function estimateCandidateBundleBytes(bundle) {
  let bytes = 0
  for (const schema of bundle.schemas.values()) bytes += JSON.stringify(schema).length * 2
  for (const candidate of bundle?.candidates ?? []) {
    bytes += 160
    bytes += `${candidate.value ?? ''}`.length * 2
    bytes += `${candidate.uniqueKey ?? ''}`.length * 2
    for (const tag of candidate.tags ?? []) bytes += `${tag}`.length * 2 + 16
    try { bytes += JSON.stringify(candidate.customFields ?? {}).length * 2 } catch { bytes += 256 }
  }
  return bytes
}

function compactRandomSelectionResult(result) {
  return {
    itemIds: result.itemIds,
    meta: result.meta,
    diagnostics: result.diagnostics,
  }
}

// 只读有界窄字段目录；一次树解析覆盖所有入口，不为每个后代发查询。
async function loadGenerationGroupDirectory(conn) {
  const [rows] = await conn.query(`SELECT id, parent_group_id, category_id, content_mode, archived, deleted_at FROM material_groups ORDER BY id LIMIT ${MAX_RANDOM_CANDIDATE_ITEMS + 1}`)
  if (rows.length > MAX_RANDOM_CANDIDATE_ITEMS) throw new Error('素材库目录超过随机候选预算，请缩小目录规模')
  return rows.map((row) => ({ id: Number(row.id), parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id),
    categoryId: row.category_id == null ? null : Number(row.category_id), contentMode: row.content_mode ?? 'direct', archived: Boolean(row.archived), deletedAt: row.deleted_at }))
}

async function resolveRequestedSource(conn, payload) {
  const source = payload.source && typeof payload.source === 'object' ? payload.source : null
  if (source?.version === 2 && source.kind !== 'smartView') {
    const groups = await loadGenerationGroupDirectory(conn)
    const index = createMaterialGroupIndex(groups)
    let roots
    if (source.kind === 'category') {
      const categoryIds = await resolveGenerationCategoryIds(conn, source.categoryId, source.includeDescendants !== false)
      const ids = categoryIds === null ? null : new Set(categoryIds)
      roots = index.roots.filter((group) => ids === null ? group.categoryId == null : ids.has(group.categoryId)).map((group) => group.id)
    } else roots = source.kind === 'custom' ? normalizedGroupIds(source.groupIds) : [Number(source.groupId)]
    if (source.kind !== 'category' && roots.some((id) => !index.isUsable(id))) throw new Error('已选素材库或其父级已失效，请重新选择生成范围')
    const groupIds = materialContentGroupIds(groups, roots, { scope: source.contentScope === 'subtree' ? 'subtree' : 'self', includeSelf: true }).sort((left, right) => left - right)
    const multi = source.kind !== 'group' || source.contentScope === 'subtree'
    return { groupId: multi ? null : Number(source.groupId), groupIds, multi }
  }
  if (source?.kind === 'smartView') {
    const smartViewId = Number(source.smartViewId)
    const row = Number.isSafeInteger(smartViewId) && smartViewId > 0 ? await loadSmartViewRow(conn, smartViewId) : null
    if (!row) throw new Error('智能集合不存在或已被删除')
    return { groupId: null, groupIds: [], multi: true, smartViewId, smartViewRule: mapSmartView(row).rule }
  }
  if (source?.kind === 'category') {
    const categoryIds = await resolveGenerationCategoryIds(conn, source.categoryId, source.includeDescendants !== false)
    if (categoryIds?.length === 0) return { groupId: null, groupIds: [], multi: true }
    const categoryClause = categoryIds === null ? 'r.category_id IS NULL' : `r.category_id IN (${categoryIds.map(() => '?').join(',')})`
    const includeModules = source.includeModules === true
    const [rows] = await conn.query(`SELECT g.id FROM material_groups g
      INNER JOIN material_groups r ON r.id = ${includeModules ? 'COALESCE(g.parent_group_id, g.id)' : 'g.id'}
      WHERE r.parent_group_id IS NULL AND ${categoryClause}
        AND ${includeModules ? '' : 'g.parent_group_id IS NULL AND '}${materialLeafGroupSql('g')}
      ORDER BY g.sort_order ASC, g.id ASC`, categoryIds ?? [])
    return { groupId: null, groupIds: rows.map((row) => Number(row.id)), multi: true }
  }
  if (source?.kind === 'custom') {
    const requestedIds = normalizedGroupIds(source.groupIds)
    if (!source.includeModules || !requestedIds.length) return { groupId: null, groupIds: requestedIds, multi: true }
    const marks = requestedIds.map(() => '?').join(',')
    const [rows] = await conn.query(`SELECT g.id FROM material_groups g WHERE ${materialLeafGroupSql('g')} AND (g.id IN (${marks}) OR g.parent_group_id IN (${marks})) ORDER BY g.id`, [...requestedIds, ...requestedIds])
    return { groupId: null, groupIds: rows.map((row) => Number(row.id)), multi: true }
  }
  if (source?.kind === 'group' && source.includeModules === true) {
    const id = Number(source.groupId)
    const [rows] = await conn.query(`SELECT g.id FROM material_groups g WHERE ${materialLeafGroupSql('g')} AND (g.id = ? OR g.parent_group_id = ?) ORDER BY g.id`, [id, id])
    return { groupId: null, groupIds: rows.map((row) => Number(row.id)), multi: true }
  }
  if (source?.kind === 'group') {
    return { groupId: Number(source.groupId), groupIds: [], multi: false }
  }
  const legacyGroupIds = normalizedGroupIds(payload.groupIds)
  return {
    groupId: Number(payload.groupId),
    groupIds: legacyGroupIds,
    multi: legacyGroupIds.length > 0,
  }
}

function normalizedGroupIds(value) {
  return Array.isArray(value)
    ? [...new Set(value.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
    : []
}

async function loadRecentHistoryItemIds(conn, { groupId, groupIds, limit, candidates }) {
  const recentLimit = Math.min(50, Math.max(0, Math.floor(Number(limit) || 0)))
  if (!recentLimit || !candidates.length) return []
  const candidateIdSet = new Set(candidates.map((candidate) => Number(candidate.id)))

  const conditions = ['h.deleted_at IS NULL', 'h.result_payload IS NOT NULL']
  const params = []
  if (Array.isArray(groupIds) && groupIds.length) {
    conditions.push(`(h.group_id IN (${groupIds.map(() => '?').join(',')}) OR h.source_label IS NOT NULL)`)
    params.push(...groupIds)
  } else if (Number.isFinite(Number(groupId)) && Number(groupId) > 0) {
    conditions.push('h.group_id = ?')
    params.push(Number(groupId))
  }

  const [rows] = await conn.query(
    // 正常历史只读序列；旧写入或损坏派生列保留原解析路径，避免数据库解析大段正文。
    `SELECT h.result_sequence_json AS sequence_json,
        CASE WHEN JSON_VALID(h.result_sequence_json)
          THEN CASE WHEN UPPER(JSON_TYPE(h.result_sequence_json)) = 'ARRAY' THEN NULL ELSE h.result_payload END
          ELSE h.result_payload END AS legacy_payload
     FROM generation_history h
     WHERE ${conditions.join(' AND ')}
     ORDER BY h.created_at DESC, h.id DESC
     LIMIT ${recentLimit}`,
    params,
  )
  const selected = []
  for (const row of rows) {
    const sequence = parseHistorySequence(row)
    for (const id of sequence) {
      if (candidateIdSet.has(id)) selected.push(id)
    }
  }
  return [...new Set(selected)]
}

function parseHistorySequence(row) {
  try {
    const sequence = row.legacy_payload == null ? JSON.parse(row.sequence_json) : JSON.parse(row.legacy_payload)?.sequence
    return Array.isArray(sequence)
      ? sequence.map(Number).filter((id) => Number.isFinite(id) && id > 0)
      : []
  } catch {
    return []
  }
}


async function loadSelectedCandidateItems(conn, itemIds, groupIds) {
  const groups = normalizedGroupIds(groupIds)
  if (!groups.length) return []
  const items = []
  let bytes = 0
  const fields = 'id, revision, group_id, item_type, title, value, tags_json, enabled, weight, content_hash, custom_fields_json'
  for (const batch of chunk(itemIds, SQL_BATCH_SIZE)) {
    const where = `id IN (${batch.map(() => '?').join(',')}) AND group_id IN (${groups.map(() => '?').join(',')})
      AND enabled = 1 AND deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM material_groups g WHERE g.id = material_items.group_id AND ${materialLeafGroupSql('g')})`
    items.push(...await loadBoundedRandomCandidates(conn, where, [...batch, ...groups], fields, (row) => {
      bytes += materialCollectionRowBytes(row)
      if (bytes > RANDOM_CANDIDATE_MAX_BYTES) throw new Error('指定素材超过随机候选字节预算，请缩小范围')
      return mapMaterialItem(row)
    }, MAX_RANDOM_CANDIDATE_ITEMS - items.length))
  }
  // 请求中的失效素材必须明示失败，不能悄悄扩大候选范围或替换为其他条目。
  if (items.length !== itemIds.length) throw new Error('已选素材中包含不属于当前范围、已停用或不可用的素材，请重新选择')
  return items.sort((left, right) => left.id - right.id)
}

async function validateSelectionPath(conn, path, source, scope) {
  if (!path) return
  if (path.version === 2) {
    const groups = await loadGenerationGroupDirectory(conn)
    if (!isMaterialGenerationPathUsable(path, groups)) throw new Error('生成路径已变化，请重新选择素材库')
    const index = createMaterialGroupIndex(groups)
    const leaf = path.steps.at(-1).groupId
    if (scope?.kind === 'group' && Number(scope.groupId) !== leaf) throw new Error('生成范围与所选路径终点不一致')
    const categories = await resolveGenerationCategoryIds(conn, path.categoryId)
    const categoryId = index.categoryIdOf(leaf)
    if (categories === null ? categoryId != null : !categories.includes(categoryId)) throw new Error('来源素材库的分类已变化，请重新选择')
    if (Object.hasOwn(path, 'libraryCategoryId')) {
      const original = await resolveGenerationCategoryIds(conn, path.libraryCategoryId, path.libraryIncludeDescendants !== false)
      if (original === null ? categoryId != null : !original.includes(categoryId)) throw new Error('抽库来源分类已变化，请重新选择')
    }
    const descendants = index.descendantIds(leaf, { includeSelf: true, usableOnly: true })
    const sourceIds = source.multi ? source.groupIds : [source.groupId]
    if (!source.smartViewId && sourceIds.some((id) => !descendants.has(id))) throw new Error('生成范围与所选路径不一致')
    return
  }
  const [rows] = await conn.query(`SELECT g.id, g.parent_group_id, g.category_id FROM material_groups g
    WHERE g.id IN (?, ?) AND ${usableMaterialGroupSql('g')}`, [path.libraryId, path.moduleId ?? path.libraryId])
  const library = rows.find((row) => Number(row.id) === Number(path.libraryId))
  const categories = await resolveGenerationCategoryIds(conn, path.categoryId)
  const categoryMatches = categories === null ? library?.category_id == null : categories.includes(Number(library?.category_id))
  if (!library || library.parent_group_id != null || !categoryMatches) throw new Error('来源素材库的分类或状态已变化，请重新选择')
  if (Object.hasOwn(path, 'libraryCategoryId')) {
    const original = await resolveGenerationCategoryIds(conn, path.libraryCategoryId, path.libraryIncludeDescendants !== false)
    if (original === null ? library.category_id != null : !original.includes(Number(library.category_id))) throw new Error('抽库来源分类已变化，请重新选择')
  }
  if (path.moduleId != null) {
    const module = rows.find((row) => Number(row.id) === Number(path.moduleId))
    if (!module || Number(module.parent_group_id) !== Number(path.libraryId)) throw new Error('所选模块不属于来源素材库，请重新选择')
    const sourceIds = source.multi ? source.groupIds : [source.groupId]
    if (!source.smartViewId && !sourceIds.includes(Number(path.moduleId))) throw new Error('生成范围与所选模块不一致')
  }
}
