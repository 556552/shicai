import { loadSmartViewItems, loadSmartViewRow, mapSmartView } from '../runtime/smart-views.mjs'
import { normalizeMaterialFieldSchema } from '../../shared/customFields.mjs'
import { cachedRandomCandidateBundle, randomCandidateDataVersion } from '../runtime/random-candidate-cache.mjs'
import { SQL_BATCH_SIZE } from '../utils/sql-batch.mjs'
import { MATERIAL_COLLECTION_LIMITS } from '../runtime/material-collection.mjs'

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

  const randomCommands = {
    async generate_random_selection(payload = {}) {
      if (!payload || typeof payload !== 'object') payload = {}
      const rule = normalizeRandomRulePayload(payload.rule)
      if (Array.isArray(payload.candidates) && payload.candidates.length) {
        const result = await (generateRandomSelectionAsync ?? generateRandomSelection)(
          rule,
          payload.candidates,
          normalizeRandomPreviousPayload(payload.previous),
        )
        return payload.compact ? compactRandomSelectionResult(result) : result
      }

      const prepared = await withReadConn(async (conn) => {
        const requestedSource = await resolveRequestedSource(conn, payload)
        const requestedGroupIds = requestedSource.groupIds
        const requestedGroupId = requestedSource.groupId
        let candidateKey
        let loadCandidateItems
        let resolvedGroupId = null
        if (requestedSource.smartViewId) {
          const smartViewRow = await loadSmartViewRow(conn, requestedSource.smartViewId)
          if (!smartViewRow) throw new Error('智能集合不存在或已被删除')
          const smartViewRule = mapSmartView(smartViewRow).rule
          candidateKey = `smart-view:${requestedSource.smartViewId}:${JSON.stringify(smartViewRule)}`
          loadCandidateItems = () => loadSmartViewItems(conn, smartViewRule, { randomCandidate: true })
        } else if (requestedSource.multi) {
          const sourceGroupIds = [...new Set(requestedGroupIds)].sort((left, right) => left - right)
          candidateKey = `groups:${sourceGroupIds.join(',')}`
          loadCandidateItems = () => sourceGroupIds.length
            ? loadItemsForGroups(conn, sourceGroupIds, { randomCandidate: true })
            : []
        } else {
          const groupId = Number.isFinite(requestedGroupId) && requestedGroupId > 0
            ? requestedGroupId
            : (await loadSettings(conn)).defaultGroupId
          resolvedGroupId = groupId
          candidateKey = `group:${groupId}`
          loadCandidateItems = () => loadItems(conn, groupId, { randomCandidate: true })
        }
        // 数据库指纹使每个服务实例共享同一失效边界，不依赖本进程 SSE。
        const version = await randomCandidateDataVersion(conn)
        candidateKey = `${version}:${candidateKey}`
        const bundle = await cachedRandomCandidateBundle(candidateKey, async () => {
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
              schemas.set(Number(row.id), normalizeMaterialFieldSchema(value))
            }
          }
          const candidates = materialRandomCandidates(items, schemas, { includeItem: false })
          return { candidates }
        }, { estimateBytes: estimateCandidateBundleBytes })
        const { candidates } = bundle
        if (requestedSource.smartViewId) requestedGroupIds.push(...new Set(candidates.map((item) => item.groupId)))
        const previous = normalizeRandomPreviousPayload(payload.previous)
        const recentItemIds = await loadRecentHistoryItemIds(conn, {
          groupId: resolvedGroupId,
          groupIds: requestedGroupIds,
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
        return { candidates, previous, version }
      })
      // Worker 等待期间不持有数据库租约，尤其不能阻塞 SQLite 的唯一写连接。
      const result = await (generateRandomSelectionAsync ?? generateRandomSelection)(rule, prepared.candidates, prepared.previous)
      const { items: selectedItems, assetsByItem } = await withReadConn(async (conn) => {
        const items = payload.compact ? [] : await loadItemsByIds(conn, result.itemIds)
        const assetsByItem = payload.includeResultAssets === true
          ? await selectedAssetGroups(conn, items, ctx.mediaAssetFromRow)
          : undefined
        // 读取正文后再校验，释放租约后发生的恢复、切库或编辑不能混入旧候选。
        if (await randomCandidateDataVersion(conn) !== prepared.version) {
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
          item: selectedById.get(Number(selection.id)) ?? selection.item,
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

function estimateCandidateBundleBytes(bundle) {
  let bytes = 0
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

async function resolveRequestedSource(conn, payload) {
  const source = payload.source && typeof payload.source === 'object' ? payload.source : null
  if (source?.kind === 'smartView') {
    const smartViewId = Number(source.smartViewId)
    return {
      groupId: null,
      groupIds: [],
      multi: true,
      smartViewId: Number.isSafeInteger(smartViewId) && smartViewId > 0 ? smartViewId : null,
    }
  }
  if (source?.kind === 'category') {
    const categoryId = Number(source.categoryId)
    const normalizedCategoryId = Number.isFinite(categoryId) && categoryId > 0 ? categoryId : null
    let rows
    if (normalizedCategoryId === null) {
      const [unclassifiedRows] = await conn.query(
        `SELECT id FROM material_groups
         WHERE deleted_at IS NULL AND archived = 0 AND category_id IS NULL
         ORDER BY sort_order ASC, id ASC`,
      )
      rows = unclassifiedRows
    } else {
      const [categoryRows] = await conn.query('SELECT id, parent_id FROM material_categories')
      const children = new Map()
      for (const row of categoryRows) {
        const parentId = row.parent_id === null ? null : Number(row.parent_id)
        const siblings = children.get(parentId) ?? []
        siblings.push(Number(row.id))
        children.set(parentId, siblings)
      }
      const categoryIds = []
      const stack = [normalizedCategoryId]
      const seen = new Set()
      while (stack.length) {
        const id = stack.pop()
        if (seen.has(id)) throw new Error('分类层级存在循环，无法安全生成')
        seen.add(id)
        categoryIds.push(id)
        stack.push(...(children.get(id) ?? []))
      }
      const knownCategoryIds = new Set(categoryRows.map((row) => Number(row.id)))
      if (!knownCategoryIds.has(normalizedCategoryId)) return { groupId: null, groupIds: [], multi: true }
      const placeholders = categoryIds.map(() => '?').join(',')
      const [categoryGroupRows] = await conn.query(
        `SELECT id FROM material_groups
         WHERE deleted_at IS NULL AND archived = 0 AND category_id IN (${placeholders})
         ORDER BY sort_order ASC, id ASC`,
        categoryIds,
      )
      rows = categoryGroupRows
    }
    return { groupId: null, groupIds: rows.map((row) => Number(row.id)), multi: true }
  }
  if (source?.kind === 'custom') {
    return { groupId: null, groupIds: normalizedGroupIds(source.groupIds), multi: true }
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
