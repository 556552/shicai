import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { mergeStoredPassword, writeDbConfig } from '../db/config.mjs'
import { testMysqlConnection } from '../db/connection.mjs'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  normalizeDesiredRetention,
  normalizeMemoryAlgorithmMode,
  saveQuoteSpotlightPreference,
  saveSettingsToDb,
} from '../db/settings.mjs'
import { generateRandomSelection } from '../random-engine.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { jsonText, parseJsonArray, parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { nonEmptyName, optionalLabel, parseLines, uniqueGroupName } from '../utils/names.mjs'
import { boundedPositiveInteger, formatBytes, numberOrZero, safeNumber } from '../utils/numbers.mjs'
import { allowedValue, normalizedBackupDateTime, objectOrEmpty } from '../utils/validation.mjs'
import { materialCustomFieldValue, normalizeCustomFieldFilters, normalizeCustomFieldValues, normalizeMaterialFieldSchema } from '../../shared/customFields.mjs'
import { createCustomFieldBackupMapper, restoreCustomFieldValuesFromBackup, restoreFieldSchemaFromBackup } from './custom-field-backup.mjs'
import {
  loadMaterialRelationBackup,
  resetMaterialRelationBackupData,
  restoreMaterialRelationBackup,
} from './material-relation-backup.mjs'
import {
  assetStoredPaths,
  decodeBackupImageBuffer, decodeImageUpload, inspectImageFile,
  mediaAssetFromRow,
  removeMaterialFiles,
  removeUnreferencedMaterialFiles,
  saveBackgroundAsset,
  saveMaterialAsset,
  sha256,
} from '../media/assets.mjs'
import {
  backgroundAssetFromRow,
  backgroundAssetSummary,
  backgroundOrderBy,
  backgroundWhereClause,
  normalizeBackgroundMotionPreset,
  normalizeBackgroundPalette,
} from '../media/backgrounds.mjs'
import { clearMediaRuntimeCaches } from '../media/cache.mjs'
import {
  HASHED_ASSET_PATH_PATTERN,
  HOST,
  MAX_JSON_BODY_BYTES,
  MAX_BACKUP_ASSET_BYTES,
  MAX_ZIP_RESTORE_BYTES,
  PORT,
  SECURITY_HEADERS,
  distDir,
  mimeTypes,
} from './config.mjs'
import {
  PUBLIC_COMMANDS,
  accessReadOnly,
  assertCommandWritable,
  accessClientKey,
  assertAccessNotLocked,
  clearAccessFailures,
  getAccessConfig,
  issueAccessToken,
  issueFeedbackWatchAccessToken,
  loadAccessAudit,
  logAccess,
  logAudit,
  logError,
  recordAccessFailure,
  requestAccessToken,
  requestAccessCanWrite,
  requestId,
  requestIpAllowed,
  requestOriginAllowed,
  responseCorsOrigin,
  revokeAccessSessions,
  signedFeedbackWatchSession,
  saveAccessMode,
  setAccessCookie,
  verifyAccessPassword,
  verifyAccessToken,
} from './access.mjs'
import {
  MEMORY_ALGORITHM_VERSION,
  ensureDatabase,
  withConfiguredConn,
  withConfiguredReadConn,
} from './schema.mjs'
import {
  cleanupExpiredImportStaging,
  importItemFromRow,
  importSessionFromRow,
  importStagingRelativePath,
  importStorageStatus,
  importTextPreview,
  loadImportAssets,
  loadImportSession,
  normalizeImportCleanupStatuses,
  normalizeImportItemStatus,
  normalizeImportItemType,
  normalizeImportSourceType,
  normalizeImportStatus,
  normalizeSessionKey,
  removeImportSessionStaging,
  removeImportStagingFiles,
  repairMissingImportMaterialAssetsOnce,
  resolveImportStagingPath, stagedAssetToMaterialImage,
  writeImportStagingFile, writeImportStagingFileFromPath, writeImportAudit,
} from './import-staging.mjs'
import { runImportQueueOnce } from './import-queue.mjs'
import { loadMaterialSourceArtifactBackup, losslessBackupMaterialValue, restoreMaterialSourceArtifactBackup } from './source-artifacts.mjs'
import { updateAutomationTask } from './automation-scheduler.mjs'
import { getWebPushPublicConfig, registerWebPushSubscription, unregisterWebPushSubscription } from './memory-notifications.mjs'
import { MAX_RANDOM_WEIGHT, normalizedWeight, remapRuleSnapshotGroupIds } from './backup-data-helpers.mjs'
import {
  backupAssetArchivePath,
  createBackupZip as createBackupZipArchive,
  createBackupZipFile as createBackupZipFileArchive,
  restoreBackupZip as restoreBackupZipArchive,
  restoreBackupZipFile as restoreBackupZipFileArchive,
} from './backup-zip.mjs'
import { addBackupZipEntry, createBackupFileReader } from './backup-stream.mjs'
import {
  createDiagnosticBundle,
  loadDataDiagnostics,
  notifyOpsAlerts,
  opsStatus,
  publicHealthStatus,
  runMediaConsistencyCheck,
  writeBackupStatus,
} from './ops.mjs'
import { writeDataVersion, writeOperationJournal, writeRestoreOperationJournal } from './operation-journal.mjs'
import {
  appData,
  appResources,
  loadPresets,
  normalizeGroupDisplayConfig,
  quoteGroupExists,
  quoteGroupId,
} from './app-data.mjs'
import {
  groupExists,
  insertMaterialAssetsFromImageIterable,
  insertMaterialAssetsFromImages,
  itemGroupId,
  loadItems,
  loadItemsByIds,
  loadItemsForGroups,
  loadMaterialItem,
  loadMaterialPage,
  loadMaterialSnapshots,
  loadQuoteSnapshots,
  materialAssetInsertValues,
  materialItemType,
  materialTitle,
  materialTitleFromNames,
  materialValue,
  optionalTitle,
  pagedResult,
  uniquePositiveIds,
  withAssetSourceMeta,
} from './material-helpers.mjs'
import {
  createHistoryMediaSnapshot,
  historyAssetInsertValues,
  historyLikePattern,
  historyWhereClause,
  loadHistory,
  loadHistoryPage,
  loadHistorySnapshots,
  normalizeHistoryQuery,
} from './history-helpers.mjs'
import { backupGenerationSourceScope, restoreGenerationSourceScope } from './generation-source-backup.mjs'
import { feedbackSettingsFromRow } from '../domain/feedback.repository.mjs'
import { loadSmartViewItemIds, loadSmartViewRow, mapSmartView, normalizeSmartViewRule } from './smart-views.mjs'
import {
  extractTags,
  importSourceTags,
  mergedTagsJson,
  normalizeTags,
  rebuildTagIndex,
  syncItemTags,
  syncItemTagsBatch,
  syncMaterialGroupTags,
  syncQuoteGroupTags,
  tagsJsonFromBackup,
} from './tags.mjs'
import {
  adaptiveMemoryOutcome,
  backfillMemoryPlans,
  createMemoryPlanForHistory,
  incrementMemoryCounter,
  loadMemoryCardCandidates,
  mapMemoryReview,
  memoryCardCandidatesFromHistory,
  memoryIntervalLabel,
  memoryRatingLabel,
  memoryReviewSelectSql,
  normalizeMemoryCounter,
  normalizeMemoryDifficulty,
  normalizeMemoryElapsedDays,
  normalizeMemoryRating,
  normalizeMemoryStabilityDays,
  normalizeMemoryStatus,
  syncMemoryCardsForHistory,
} from './memory-helpers.mjs'

const MAX_GENERATION_COUNT = 10000
const RANDOM_STATS_BATCH_SIZE = 1_000
const MAX_MYSQL_UNSIGNED_INT = 4_294_967_295
const MAX_COMPLEX_MATERIAL_ITEMS = 2500
const MAX_IMAGES_PER_MATERIAL = 2000
const MAX_IMAGE_UPLOADS_PER_REQUEST = 120

function materialRandomCandidates(items, schemas = new Map()) {
  return items.map((item) => {
    const schema = schemas.get(Number(item.groupId))
    const customFields = { ...(item.customFields ?? {}) }
    for (const field of schema?.fields ?? []) {
      if (field.type === 'formula') customFields[field.id] = materialCustomFieldValue(item, field, schema)
    }
    return {
    id: item.id,
    groupId: item.groupId,
    value: item.value,
    weight: item.weight,
    enabled: item.enabled,
    uniqueKey: item.contentHash || `${item.groupId}:id:${item.id}`,
    tags: Array.isArray(item.tags) ? item.tags : [],
    itemType: item.itemType,
    customFields,
    item,
  }})
}

function normalizeRandomRulePayload(rule = {}) {
  const source = objectOrEmpty(rule)
  const groupRatios = {}
  const ratioSource = objectOrEmpty(source.groupRatios)
  if (Object.keys(ratioSource).length) {
    for (const [groupId, ratio] of Object.entries(ratioSource)) {
      const id = Number(groupId)
      if (Number.isFinite(id) && id > 0) groupRatios[id] = normalizedWeight(ratio)
    }
  }

  return {
    count: Math.min(MAX_GENERATION_COUNT, Math.max(1, Math.floor(safeNumber(source.count) ?? 1))),
    allowRepeat: Boolean(source.allowRepeat),
    seed: optionalLabel(source.seed) ?? undefined,
    weightMode: allowedValue(source.weightMode, ['item', 'groupRatio', 'equal'], 'item'),
    groupRatios,
    filters: normalizeRandomFiltersPayload(source.filters),
    excludePrevious: Boolean(source.excludePrevious),
    excludeScope: allowedValue(source.excludeScope, ['itemId', 'uniqueKey', 'both'], 'itemId'),
    fairness: normalizeRandomFairnessPayload(source.fairness),
    engine: 'server',
  }
}

function normalizeRandomFiltersPayload(filters = {}) {
  const source = objectOrEmpty(filters)
  const textList = (value) => Array.isArray(value)
    ? [...new Set(value.map((item) => optionalLabel(item)?.replace(/^#+/, '').toLowerCase()).filter(Boolean))]
    : []
  const groupIds = Array.isArray(source.groupIds)
    ? [...new Set(source.groupIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
    : []
  return {
    tags: textList(source.tags),
    itemTypes: textList(source.itemTypes),
    groupIds,
    tagMatch: source.tagMatch === 'all' ? 'all' : 'any',
    customFields: normalizeCustomFieldFilters(source.customFields),
  }
}

function normalizeRandomFairnessPayload(fairness = {}) {
  const source = objectOrEmpty(fairness)
  const mode = allowedValue(source.mode, ['off', 'cooldown', 'decay', 'pity', 'balanced'], 'off')
  return {
    enabled: Boolean(source.enabled && mode !== 'off'),
    mode,
    cooldownRounds: Math.max(0, Math.floor(safeNumber(source.cooldownRounds) ?? 1)),
    recentPenalty: Math.min(0.95, Math.max(0, safeNumber(source.recentPenalty) ?? 0.5)),
    longMissedBoost: Math.max(0, safeNumber(source.longMissedBoost) ?? 0.2),
    maxBoost: Math.min(MAX_RANDOM_WEIGHT, Math.max(1, safeNumber(source.maxBoost) ?? 3)),
    pityAfterMisses: Math.max(1, Math.floor(safeNumber(source.pityAfterMisses) ?? 8)),
  }
}

function normalizeRandomPreviousPayload(previous = {}) {
  const source = objectOrEmpty(previous)
  return {
    selectedItemIds: Array.isArray(source.selectedItemIds) ? source.selectedItemIds : [],
    selectedUniqueKeys: Array.isArray(source.selectedUniqueKeys) ? source.selectedUniqueKeys : [],
  }
}

async function loadRandomItemStats(conn, itemIds) {
  const stats = {}
  const trackedIds = new Set(itemIds.map((id) => String(id)))
  if (!trackedIds.size) return stats

  for (const id of trackedIds) {
    stats[id] = { hitCount: 0, missRounds: 0 }
  }

  try {
    const trackedIdList = [...trackedIds]
    for (let offset = 0; offset < trackedIdList.length; offset += RANDOM_STATS_BATCH_SIZE) {
      const trackedIdBatch = trackedIdList.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)
      const placeholders = trackedIdBatch.map(() => '?').join(',')
      const [rows] = await conn.query(
        `SELECT item_id, hit_count, miss_rounds, last_hit_history_id,
          DATE_FORMAT(last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_hit_at
         FROM random_item_stats
         WHERE item_id IN (${placeholders})`,
        trackedIdBatch,
      )
      for (const row of rows) {
        const id = String(row.item_id)
        stats[id] = {
          hitCount: Number(row.hit_count ?? 0),
          missRounds: Number(row.miss_rounds ?? 0),
          lastHitRound: row.last_hit_history_id ? Number(row.miss_rounds ?? 0) : undefined,
          lastHitAt: row.last_hit_at ?? undefined,
        }
        trackedIds.delete(id)
      }
    }
  } catch (error) {
    if (error?.code !== 'ER_NO_SUCH_TABLE') throw error
  }

  if (trackedIds.size) {
    Object.assign(stats, await loadRecentRandomItemStatsFromHistory(conn, [...trackedIds]))
  }
  return stats
}

async function loadRecentRandomItemStatsFromHistory(conn, itemIds) {
  const stats = {}
  const trackedIds = new Set(itemIds.map((id) => String(id)))
  if (!trackedIds.size) return stats

  const [rows] = await conn.query(`
    SELECT id, result_payload, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history
    WHERE result_payload IS NOT NULL AND deleted_at IS NULL
    ORDER BY id DESC
    LIMIT 200
  `)

  for (const id of trackedIds) {
    stats[id] = { hitCount: 0, missRounds: rows.length }
  }

  rows.forEach((row, round) => {
    const payload = parseJsonObject(row.result_payload)
    const sequence = Array.isArray(payload?.sequence) ? [...new Set(payload.sequence.map((id) => String(id)))] : []
    sequence.forEach((id) => {
      if (!trackedIds.has(id)) return
      const current = stats[id]
      current.hitCount += 1
      if (current.lastHitRound === undefined) {
        current.lastHitRound = round
        current.missRounds = round
        current.lastHitAt = row.created_at
      }
    })
  })

  return stats
}

async function loadRandomStatsRows(conn, payload = {}) {
  const groupId = Number(payload.groupId)
  const params = []
  const groupClause = Number.isFinite(groupId) && groupId > 0 ? 'AND i.group_id = ?' : ''
  if (groupClause) params.push(groupId)
  const [rows] = await conn.query(
    `
    SELECT
      i.id AS item_id,
      i.group_id,
      i.item_type,
      i.title,
      i.value,
      i.enabled,
      i.weight,
      COALESCE(s.unique_key, COALESCE(NULLIF(i.content_hash, ''), CONCAT(i.item_type, ':', i.value))) AS unique_key,
      COALESCE(s.hit_count, 0) AS hit_count,
      COALESCE(s.miss_rounds, 0) AS miss_rounds,
      s.last_hit_history_id,
      DATE_FORMAT(s.last_hit_at, '%Y-%m-%d %H:%i:%s') AS last_hit_at,
      DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_items i
    LEFT JOIN random_item_stats s ON s.item_id = i.id
    WHERE i.deleted_at IS NULL ${groupClause}
    ORDER BY hit_count DESC, miss_rounds DESC, i.id DESC
    LIMIT 1000
    `,
    params,
  )
  return rows.map((row) => ({
    itemId: Number(row.item_id),
    groupId: Number(row.group_id),
    itemType: row.item_type || 'text',
    title: row.title,
    value: row.value,
    enabled: Number(row.enabled) !== 0,
    weight: Number(row.weight ?? 1),
    uniqueKey: row.unique_key || '',
    hitCount: Number(row.hit_count ?? 0),
    missRounds: Number(row.miss_rounds ?? 0),
    lastHitHistoryId: row.last_hit_history_id ? Number(row.last_hit_history_id) : null,
    lastHitAt: row.last_hit_at ?? null,
    updatedAt: row.updated_at ?? null,
  }))
}

async function clearRandomStatsRows(conn, payload = {}) {
  const groupId = Number(payload.groupId)
  if (Number.isFinite(groupId) && groupId > 0) {
    const [result] = await conn.execute(
      `DELETE s FROM random_item_stats s
       INNER JOIN material_items i ON i.id = s.item_id
       WHERE i.group_id = ?`,
      [groupId],
    )
    return {
      deletedCount: Number(result?.affectedRows ?? 0),
      message: '已清空当前素材库随机统计',
    }
  }
  const [result] = await conn.execute('DELETE FROM random_item_stats')
  return {
    deletedCount: Number(result?.affectedRows ?? 0),
    message: '已清空全部随机统计',
  }
}

function randomStatsGroupIds(groupId, ruleSnapshot) {
  if (ruleSnapshot?.useMixedGroups && Array.isArray(ruleSnapshot.activeMixedGroupIds)) {
    return [...new Set(ruleSnapshot.activeMixedGroupIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))]
  }
  const id = Number(groupId)
  return Number.isFinite(id) && id > 0 ? [id] : []
}

async function syncRandomItemStats(conn, historyId, resultItemIds, ruleSnapshot, groupId) {
  const selectedIds = resultItemIds.map(Number).filter((id) => Number.isFinite(id) && id > 0)
  const selectedSet = new Set(selectedIds)
  const groupIds = randomStatsGroupIds(groupId, ruleSnapshot)
  let candidateIds = [...selectedSet]

  const smartViewId = ruleSnapshot?.sourceScope?.kind === 'smartView'
    ? Number(ruleSnapshot.sourceScope.smartViewId)
    : null
  if (Number.isSafeInteger(smartViewId) && smartViewId > 0) {
    const smartViewRow = await loadSmartViewRow(conn, smartViewId)
    if (smartViewRow) {
      candidateIds = [...new Set([...candidateIds, ...await loadSmartViewItemIds(conn, mapSmartView(smartViewRow).rule)])]
    }
  } else if (groupIds.length) {
    const placeholders = groupIds.map(() => '?').join(',')
    const [rows] = await conn.query(
      `SELECT id FROM material_items
       WHERE group_id IN (${placeholders}) AND enabled = 1 AND deleted_at IS NULL`,
      groupIds,
    )
    candidateIds = [...new Set([...candidateIds, ...rows.map((row) => Number(row.id)).filter((id) => Number.isFinite(id))])]
  }

  const missedIds = candidateIds.filter((id) => !selectedSet.has(id))
  // 中文注释：大素材库按批更新未命中统计，避免单条 SQL 参数过多导致生成完成后保存失败。
  for (let offset = 0; offset < missedIds.length; offset += RANDOM_STATS_BATCH_SIZE) {
    const missedIdBatch = missedIds.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)
    const placeholders = missedIdBatch.map(() => '?').join(',')
    await conn.query(
      `INSERT INTO random_item_stats (item_id, group_id, unique_key, hit_count, miss_rounds)
       SELECT id, group_id, COALESCE(NULLIF(content_hash, ''), CONCAT(item_type, ':', value)), 0, 1
       FROM material_items
       WHERE id IN (${placeholders})
       ON DUPLICATE KEY UPDATE
         group_id = VALUES(group_id),
         unique_key = VALUES(unique_key),
         miss_rounds = miss_rounds + 1,
         updated_at = CURRENT_TIMESTAMP`,
      missedIdBatch,
    )
  }

  // 中文注释：命中侧同样集合化——原先逐条 upsert（保存 10000 条=10000 条 SQL 同一事务持锁）。
  // allowRepeat 下同一素材可出现多次且每次都计一次命中：按「轮次」批量，第 n 轮处理出现
  // 次数 ≥n 的素材，轮数=最大重复次数（无重复时恰为 1 轮），语句数 ~10000 → ~10。
  const hitCounts = new Map()
  for (const id of selectedIds) hitCounts.set(id, (hitCounts.get(id) ?? 0) + 1)
  let round = 1
  let roundIds = [...hitCounts.keys()]
  while (roundIds.length) {
    for (let offset = 0; offset < roundIds.length; offset += RANDOM_STATS_BATCH_SIZE) {
      const hitIdBatch = roundIds.slice(offset, offset + RANDOM_STATS_BATCH_SIZE)
      const placeholders = hitIdBatch.map(() => '?').join(',')
      await conn.execute(
        `INSERT INTO random_item_stats
          (item_id, group_id, unique_key, hit_count, miss_rounds, last_hit_history_id, last_hit_at)
         SELECT id, group_id, COALESCE(NULLIF(content_hash, ''), CONCAT(item_type, ':', value)), 1, 0, ?, CURRENT_TIMESTAMP
         FROM material_items
         WHERE id IN (${placeholders})
         ON DUPLICATE KEY UPDATE
           group_id = VALUES(group_id),
           unique_key = VALUES(unique_key),
           hit_count = hit_count + 1,
           miss_rounds = 0,
           last_hit_history_id = VALUES(last_hit_history_id),
           last_hit_at = VALUES(last_hit_at),
           updated_at = CURRENT_TIMESTAMP`,
        [historyId, ...hitIdBatch],
      )
    }
    round += 1
    roundIds = roundIds.filter((id) => (hitCounts.get(id) ?? 0) >= round)
  }
}

function actorLabel(req, payload = {}) {
  const explicit = optionalLabel(payload.actorLabel)
  if (!req) return explicit || 'system'
  return `browser:${accessClientKey(req)}`.slice(0, 120)
}

function sourceDeviceLabel(req, payload = {}) {
  const explicit = optionalLabel(payload.sourceDevice)
  if (explicit) return explicit.slice(0, 500)
  if (!req) return 'system'
  const userAgentHeader = req.headers?.['user-agent']
  const clientIdHeader = req.headers?.['x-client-id']
  const userAgent = `${Array.isArray(userAgentHeader) ? userAgentHeader[0] : userAgentHeader ?? ''}`.trim()
  const clientId = `${Array.isArray(clientIdHeader) ? clientIdHeader[0] : clientIdHeader ?? ''}`.trim()
  return [userAgent || '未知设备', clientId ? `客户端 ${clientId}` : ''].filter(Boolean).join(' · ').slice(0, 500)
}

async function softDeleteRows(conn, table, ids, actor, extraWhere = '', extraParams = []) {
  const rowIds = uniquePositiveIds(ids)
  if (!rowIds.length) return 0
  const placeholders = rowIds.map(() => '?').join(',')
  const [result] = await conn.query(
    `UPDATE ${table}
     SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ?
     WHERE id IN (${placeholders}) AND deleted_at IS NULL ${extraWhere}`,
    [optionalLabel(actor), ...rowIds, ...extraParams],
  )
  return Number(result.affectedRows ?? 0)
}

async function restoreRows(conn, table, ids) {
  const rowIds = uniquePositiveIds(ids)
  if (!rowIds.length) return 0
  const [result] = await conn.query(
    `UPDATE ${table}
     SET deleted_at = NULL, deleted_by = NULL
     WHERE id IN (${rowIds.map(
       () => '?').join(',')})`,
    rowIds,
  )
  return Number(result.affectedRows ?? 0)
}

async function loadRecycleBin(conn, limit = 80) {
  const safeLimit = boundedPositiveInteger(limit, 80, 200)
  const [rows] = await conn.query(
    `
    SELECT * FROM (
      SELECT * FROM (
        SELECT 'material_group' AS target_type, g.id AS target_id, g.name AS label,
          CONCAT(COUNT(i.id), ' 条素材') AS summary, g.deleted_by,
          DATE_FORMAT(g.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM material_groups g
        LEFT JOIN material_items i ON i.group_id = g.id
        WHERE g.deleted_at IS NOT NULL
        GROUP BY g.id, g.name, g.deleted_by, g.deleted_at
        ORDER BY g.deleted_at DESC
        LIMIT ${safeLimit}
      ) material_group_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'material_item' AS target_type, i.id AS target_id,
          COALESCE(i.title, SUBSTRING(i.value, 1, 80), '素材') AS label,
          g.name AS summary, i.deleted_by,
          DATE_FORMAT(i.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM material_items i
        LEFT JOIN material_groups g ON g.id = i.group_id
        WHERE i.deleted_at IS NOT NULL
        ORDER BY i.deleted_at DESC
        LIMIT ${safeLimit}
      ) material_item_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'quote_group' AS target_type, g.id AS target_id, g.name AS label,
          CONCAT(COUNT(i.id), ' 条语录') AS summary, g.deleted_by,
          DATE_FORMAT(g.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM quote_groups g
        LEFT JOIN quote_items i ON i.group_id = g.id
        WHERE g.deleted_at IS NOT NULL
        GROUP BY g.id, g.name, g.deleted_by, g.deleted_at
        ORDER BY g.deleted_at DESC
        LIMIT ${safeLimit}
      ) quote_group_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'quote_item' AS target_type, q.id AS target_id, SUBSTRING(q.value, 1, 80) AS label,
          g.name AS summary, q.deleted_by,
          DATE_FORMAT(q.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM quote_items q
        LEFT JOIN quote_groups g ON g.id = q.group_id
        WHERE q.deleted_at IS NOT NULL
        ORDER BY q.deleted_at DESC
        LIMIT ${safeLimit}
      ) quote_item_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'history' AS target_type, h.id AS target_id,
          COALESCE(h.source_label, g.name, '历史记录') AS label,
          CONCAT(h.count_requested, ' 条 · ', DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s')) AS summary,
          h.deleted_by,
          DATE_FORMAT(h.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM generation_history h
        LEFT JOIN material_groups g ON g.id = h.group_id
        WHERE h.deleted_at IS NOT NULL
        ORDER BY h.deleted_at DESC
        LIMIT ${safeLimit}
      ) history_entries
      UNION ALL
      SELECT * FROM (
        SELECT 'background_asset' AS target_type, b.id AS target_id,
          COALESCE(b.title, b.file_name, '背景图片') AS label,
          CONCAT('背景图库 · ', COALESCE(b.motion_preset, 'soft')) AS summary,
          b.deleted_by,
          DATE_FORMAT(b.deleted_at, '%Y-%m-%d %H:%i:%s') AS deleted_at
        FROM background_assets b
        WHERE b.deleted_at IS NOT NULL
        ORDER BY b.deleted_at DESC
        LIMIT ${safeLimit}
      ) background_entries
    ) recycle_entries
    ORDER BY deleted_at DESC
    LIMIT ${safeLimit}
    `,
  )
  return rows.map((row) => ({
    targetType: row.target_type,
    targetId: Number(row.target_id),
    label: row.label ?? '',
    summary: row.summary ?? '',
    deletedBy: row.deleted_by ?? null,
    deletedAt: row.deleted_at,
  }))
}

async function restoreRecycleEntry(conn, targetType, targetId) {
  const id = Number(targetId)
  if (!id) throw new Error('回收站条目不存在')
  if (targetType === 'material_group') return restoreRows(conn, 'material_groups', [id])
  if (targetType === 'material_item') {
    const [rows] = await conn.execute('SELECT group_id FROM material_items WHERE id = ?', [id])
    if (rows[0]?.group_id) await restoreRows(conn, 'material_groups', [Number(rows[0].group_id)])
    return restoreRows(conn, 'material_items', [id])
  }
  if (targetType === 'quote_group') return restoreRows(conn, 'quote_groups', [id])
  if (targetType === 'quote_item') {
    const [rows] = await conn.execute('SELECT group_id FROM quote_items WHERE id = ?', [id])
    if (rows[0]?.group_id) await restoreRows(conn, 'quote_groups', [Number(rows[0].group_id)])
    return restoreRows(conn, 'quote_items', [id])
  }
  if (targetType === 'history') return restoreRows(conn, 'generation_history', [id])
  if (targetType === 'background_asset') return restoreRows(conn, 'background_assets', [id])
  throw new Error('不支持的回收站类型')
}

// 中文注释：操作日志支持后端筛选，避免日志较多时前端只能过滤当前页。
async function loadOperationJournal(conn, query = 30) {
  const options = typeof query === 'object' && query ? query : { limit: query }
  const safeLimit = boundedPositiveInteger(options.limit, 30, 200)
  const where = []
  const params = []
  const actorQuery = optionalLabel(options.actorQuery ?? options.actor_query)
  const targetType = optionalLabel(options.targetType ?? options.target_type)
  const action = optionalLabel(options.action)
  const status = optionalLabel(options.status)
  const reversible = typeof options.reversible === 'boolean' ? options.reversible : null
  const from = optionalLabel(options.from)
  const to = optionalLabel(options.to)
  if (actorQuery) {
    where.push('actor_label LIKE ?')
    params.push(`%${actorQuery}%`)
  }
  if (targetType && targetType !== 'all') {
    where.push('target_type = ?')
    params.push(targetType)
  }
  if (action && action !== 'all') {
    where.push('action = ?')
    params.push(action)
  }
  if (status && status !== 'all') {
    where.push('status = ?')
    params.push(status)
  }
  if (reversible !== null) {
    where.push('reversible = ?')
    params.push(reversible ? 1 : 0)
  }
  if (from) {
    where.push('created_at >= ?')
    params.push(from)
  }
  if (to) {
    where.push('created_at <= ?')
    params.push(to)
  }
  const [rows] = await conn.query(
    `SELECT id, operation_key, action, target_type, actor_label, reversible, status, summary,
       DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(undone_at, '%Y-%m-%d %H:%i:%s') AS undone_at
     FROM operation_journal
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY created_at DESC, id DESC
     LIMIT ${safeLimit}`,
    params,
  )
  return rows.map((row) => ({
    id: Number(row.id),
    operationKey: row.operation_key,
    action: row.action,
    targetType: row.target_type,
    actorLabel: row.actor_label,
    reversible: Number(row.reversible) !== 0,
    status: row.status,
    summary: row.summary,
    createdAt: row.created_at,
    undoneAt: row.undone_at,
  }))
}

async function undoOperation(conn, operationId, actor) {
  const [rows] = await conn.execute('SELECT * FROM operation_journal WHERE id = ? LIMIT 1', [operationId])
  const operation = rows[0]
  if (!operation) throw new Error('操作记录不存在')
  if (Number(operation.reversible) === 0) throw new Error('该操作不支持撤销')
  if (operation.status !== 'active') throw new Error('该操作已经处理过')
  const before = parseJsonObject(operation.before_json) ?? {}
  const after = parseJsonObject(operation.after_json) ?? {}

  if (operation.action === 'restore_backup') {
    if (!before.backup) throw new Error('恢复前快照缺失，无法回滚')
    const defaultGroupId = await restoreBackupData(conn, before.backup)
    await conn.execute(
      "UPDATE operation_journal SET status = 'undone', undone_at = CURRENT_TIMESTAMP WHERE id = ?",
      [operationId],
    )
    await writeOperationJournal(conn, {
      action: 'undo_restore_backup',
      targetType: 'backup',
      actorLabel: actor,
      reversible: false,
      summary: '已回滚备份恢复',
      payload: { operationId },
    })
    return { defaultGroupId, message: '已回滚备份恢复' }
  }

  await conn.beginTransaction()
  try {
    let message = '操作已撤销'
    if (['add_items', 'add_complex_items', 'commit_import_session'].includes(operation.action)) {
      const count = await softDeleteRows(conn, 'material_items', after.itemIds ?? [], actor)
      message = `已撤销新增素材 ${count} 条`
    } else if (operation.action === 'add_quotes') {
      const count = await softDeleteRows(conn, 'quote_items', after.itemIds ?? [], actor)
      message = `已撤销新增语录 ${count} 条`
    } else if (['delete_item', 'batch_delete_items', 'clear_group_items', 'rollback_import_session'].includes(operation.action)) {
      const count = await restoreRows(conn, 'material_items', before.itemIds ?? [])
      message = `已恢复素材 ${count} 条`
    } else if (operation.action === 'delete_group') {
      const count = await restoreRows(conn, 'material_groups', before.groupIds ?? [])
      message = `已恢复素材库 ${count} 个`
    } else if (operation.action === 'delete_quote_group') {
      const count = await restoreRows(conn, 'quote_groups', before.groupIds ?? [])
      message = `已恢复语录库 ${count} 个`
    } else if (operation.action === 'delete_quote') {
      const count = await restoreRows(conn, 'quote_items', before.itemIds ?? [])
      message = `已恢复语录 ${count} 条`
    } else if (['delete_history', 'clear_history'].includes(operation.action)) {
      const count = await restoreRows(conn, 'generation_history', before.historyIds ?? [])
      message = `已恢复历史 ${count} 条`
    } else if (operation.action === 'delete_background_asset') {
      const count = await restoreRows(conn, 'background_assets', before.backgroundIds ?? [])
      message = `已恢复背景图片 ${count} 张`
    } else {
      throw new Error('该操作暂无撤销实现')
    }
    await conn.execute(
      "UPDATE operation_journal SET status = 'undone', undone_at = CURRENT_TIMESTAMP WHERE id = ?",
      [operationId],
    )
    await writeOperationJournal(conn, {
      action: `undo_${operation.action}`,
      targetType: operation.target_type,
      actorLabel: actor,
      reversible: false,
      summary: message,
      payload: { operationId },
    })
    await conn.commit()
    return { defaultGroupId: null, message }
  } catch (error) {
    await conn.rollback()
    throw error
  }
}

// ZIP 容器逻辑放在独立模块，数据装配仍复用当前备份实现，避免和业务 helper 形成循环依赖。
async function createBackupZip(conn, options = {}) {
  return createBackupZipArchive(conn, { createBackupData, ...options })
}

async function createBackupZipFile(conn, filePath, options = {}) { return createBackupZipFileArchive(conn, filePath, { createBackupData, ...options }) }

// ZIP 恢复只负责解析归档，实际数据落库继续走 restoreBackupData。
async function restoreBackupZip(conn, buffer, options = {}) { return restoreBackupZipArchive(conn, buffer, { restoreBackupData, ...options }) }

async function restoreBackupZipFile(conn, filePath, options = {}) { return restoreBackupZipFileArchive(conn, filePath, { restoreBackupData, ...options }) }

async function createBackupData(conn, options = {}) {
  await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
  await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT')
  let snapshotActive = true
  try {
    const backup = await collectBackupData(conn, {
      ...options,
      releaseSnapshot: async () => {
        if (!snapshotActive) return
        await conn.commit()
        snapshotActive = false
      },
    })
    if (snapshotActive) {
      await conn.commit()
      snapshotActive = false
    }
    return backup
  } catch (error) {
    if (snapshotActive) await conn.rollback().catch(() => undefined)
    throw error
  }
}

async function collectBackupData(conn, options = {}) {
  const assetMode = options.assetMode ?? 'base64'
  const zipFiles = options.zipFiles
  const settings = await loadSettings(conn)
  const [backupSizeRows] = await conn.query(`
    SELECT COALESCE(SUM(file_size), 0) AS total_bytes
    FROM (
      SELECT file_path, MAX(file_size) AS file_size
      FROM (
        SELECT a.file_path, a.file_size
        FROM material_assets a
        INNER JOIN material_items i ON i.id = a.item_id
        INNER JOIN material_groups g ON g.id = i.group_id
        WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
        UNION ALL
        SELECT a.thumbnail_path AS file_path, a.thumbnail_size AS file_size
        FROM material_assets a
        INNER JOIN material_items i ON i.id = a.item_id
        INNER JOIN material_groups g ON g.id = i.group_id
        WHERE a.thumbnail_path IS NOT NULL AND i.deleted_at IS NULL AND g.deleted_at IS NULL
        UNION ALL
        SELECT a.file_path, a.file_size
        FROM generation_history_assets a
        INNER JOIN generation_history h ON h.id = a.history_id
        WHERE h.deleted_at IS NULL
        UNION ALL
        SELECT a.thumbnail_path AS file_path, a.thumbnail_size AS file_size
        FROM generation_history_assets a
        INNER JOIN generation_history h ON h.id = a.history_id
        WHERE a.thumbnail_path IS NOT NULL AND h.deleted_at IS NULL
        UNION ALL
        SELECT a.file_path, a.file_size
        FROM background_assets a
        WHERE a.deleted_at IS NULL
        UNION ALL
        SELECT a.thumbnail_path AS file_path, a.thumbnail_size AS file_size
        FROM background_assets a
        WHERE a.thumbnail_path IS NOT NULL AND a.deleted_at IS NULL
      ) asset_files
      GROUP BY file_path
    ) unique_files
  `)
  const estimatedAssetBytes = Number(backupSizeRows[0]?.total_bytes ?? 0)
  if (assetMode !== 'omit' && estimatedAssetBytes > MAX_BACKUP_ASSET_BYTES) {
    throw new Error(`图片数据超过 ${formatBytes(MAX_BACKUP_ASSET_BYTES)}，请分批导出素材或先清理不需要的图片`)
  }
  const [categoryRows] = await conn.query('SELECT id, name, parent_id, sort_order FROM material_categories ORDER BY sort_order ASC, id ASC')
  const [groupRows] = await conn.query('SELECT id, name, category_id, sort_order, display_config_json, field_schema_json FROM material_groups WHERE deleted_at IS NULL ORDER BY id ASC')
  const [itemRows] = await conn.query(
    `SELECT i.id, i.group_id, i.item_type, i.title, i.value, i.tags_json, i.enabled, i.weight, i.content_hash,
       i.note, i.favorite, i.pinned, i.source_meta_json, i.custom_fields_json
     FROM material_items i
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
     ORDER BY i.group_id ASC, i.id ASC`,
  )
  const [readingStateRows] = await conn.query(`
    SELECT s.item_id, s.status, s.progress, s.position_offset, s.position_label, s.summary,
      s.review_questions_json, s.insights_hash,
      DATE_FORMAT(s.last_read_at, '%Y-%m-%d %H:%i:%s') AS last_read_at,
      DATE_FORMAT(s.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at
    FROM material_reading_states s
    INNER JOIN material_items i ON i.id = s.item_id
    INNER JOIN material_groups g ON g.id = i.group_id
    WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
    ORDER BY s.item_id ASC
  `)
  const [readingAnnotationRows] = await conn.query(`
    SELECT a.item_id, a.annotation_type, a.start_offset, a.end_offset, a.excerpt, a.note, a.color,
      DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(a.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM material_reading_annotations a
    INNER JOIN material_items i ON i.id = a.item_id
    INNER JOIN material_groups g ON g.id = i.group_id
    WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
    ORDER BY a.item_id ASC, a.start_offset ASC, a.id ASC
  `)
  const [assetRows] = await conn.query(
    `SELECT a.item_id, a.file_name, a.file_path, a.mime_type, a.file_size, a.content_hash,
       a.thumbnail_path, a.thumbnail_mime_type, a.thumbnail_size, a.sort_order
     FROM material_assets a
     INNER JOIN material_items i ON i.id = a.item_id
     INNER JOIN material_groups g ON g.id = i.group_id
     WHERE i.deleted_at IS NULL AND g.deleted_at IS NULL
     ORDER BY a.item_id ASC, a.sort_order ASC, a.id ASC`,
  )
  const [historyRows] = await conn.query(`
    SELECT
      h.id,
      g.name AS group_name,
      h.source_label,
      h.result_name,
      h.result_set,
      h.count_requested,
      h.allow_repeat,
      h.output_format,
      h.include_index,
      h.result,
      h.result_payload,
      h.rule_snapshot,
      h.favorite,
      DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM generation_history h
    LEFT JOIN material_groups g ON g.id = h.group_id
    WHERE h.deleted_at IS NULL
    ORDER BY h.created_at ASC, h.id ASC
  `)
  const [historyAssetRows] = await conn.query(`
    SELECT a.id, a.history_id, a.source_item_id, a.file_name, a.file_path, a.mime_type, a.file_size,
      a.thumbnail_path, a.thumbnail_mime_type, a.thumbnail_size, a.sort_order
    FROM generation_history_assets a
    INNER JOIN generation_history h ON h.id = a.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY a.history_id ASC, a.source_item_id ASC, a.sort_order ASC, a.id ASC
  `)
  const [backgroundAssetRows] = await conn.query(`
    SELECT id, title, file_name, file_path, mime_type, file_size, content_hash, palette_json,
      thumbnail_path, thumbnail_mime_type, thumbnail_size,
      tags_json, weight, enabled, motion_preset, created_at, updated_at
    FROM background_assets
    WHERE deleted_at IS NULL
    ORDER BY id ASC
  `)
  const [quoteGroupRows] = await conn.query(
    'SELECT id, name FROM quote_groups WHERE deleted_at IS NULL ORDER BY id ASC',
  )
  const [quoteItemRows] = await conn.query(
    `SELECT
       q.group_id,
       q.value,
       q.tags_json,
       q.enabled,
       q.weight,
       q.pinned,
       q.click_count,
       DATE_FORMAT(q.last_clicked_at, '%Y-%m-%d %H:%i:%s') AS last_clicked_at
     FROM quote_items q
     INNER JOIN quote_groups g ON g.id = q.group_id
     WHERE q.deleted_at IS NULL AND g.deleted_at IS NULL
     ORDER BY q.group_id ASC, q.id ASC`,
  )
  const [memoryPlanRows] = await conn.query(`
    SELECT p.id, p.history_id, p.card_id, p.enabled, p.state, p.difficulty, p.stability_days, p.desired_retention,
      review_count, lapse_count,
      DATE_FORMAT(p.last_reviewed_at, '%Y-%m-%d %H:%i:%s') AS last_reviewed_at,
      DATE_FORMAT(p.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
      p.algorithm_version,
      DATE_FORMAT(p.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(p.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM memory_plans p
    INNER JOIN generation_history h ON h.id = p.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY p.id ASC
  `)
  const [memoryCardRows] = await conn.query(`
    SELECT c.id, c.history_id, c.source_item_id, c.item_key, c.position, c.front, c.answer,
      c.hint, c.explanation, c.source_revision, c.source_checked_revision,
      c.source_hash, c.source_checked_hash, c.snapshot_json
    FROM memory_cards c
    INNER JOIN generation_history h ON h.id = c.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY c.history_id, c.position, c.id
  `)
  const [memoryReviewRows] = await conn.query(`
    SELECT r.id, r.plan_id, r.history_id, r.stage, r.interval_minutes, r.interval_label,
      DATE_FORMAT(r.due_at, '%Y-%m-%d %H:%i:%s') AS due_at,
      r.status,
      DATE_FORMAT(r.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at,
      DATE_FORMAT(r.postponed_until, '%Y-%m-%d %H:%i:%s') AS postponed_until,
      DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(r.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM memory_reviews r
    INNER JOIN generation_history h ON h.id = r.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY r.id ASC
  `)
  const [memoryLogRows] = await conn.query(`
    SELECT l.id, l.request_id, l.plan_id, l.review_id, l.next_review_id, l.history_id, l.rating,
      l.elapsed_days, l.previous_state, l.previous_difficulty, l.previous_stability_days,
      l.previous_review_count, l.previous_lapse_count,
      DATE_FORMAT(l.previous_due_at, '%Y-%m-%d %H:%i:%s') AS previous_due_at,
      l.next_state, l.next_difficulty, l.next_stability_days,
      DATE_FORMAT(l.next_due_at, '%Y-%m-%d %H:%i:%s') AS next_due_at,
      l.undone,
      DATE_FORMAT(l.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at
    FROM memory_review_logs l
    INNER JOIN generation_history h ON h.id = l.history_id
    WHERE h.deleted_at IS NULL
    ORDER BY l.id ASC
  `)
  const [learningSessionRows] = await conn.query(`
    SELECT id, method_id, method_version, source_type, source_id, source_title, goal,
      duration_minutes, status, current_step, steps_json,
      DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS started_at,
      DATE_FORMAT(completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
      DATE_FORMAT(next_review_at, '%Y-%m-%d %H:%i:%s') AS next_review_at,
      review_interval_days, reviewed_by_session_id,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM learning_sessions
    ORDER BY id ASC
  `)
  const [learningAttemptRows] = await conn.query(`
    SELECT id, session_id, step_key, action_type, object_type, object_id, response_text,
      score, confidence, used_hint, error_type, duration_ms, feedback_json,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM learning_attempts
    ORDER BY id ASC
  `)
  const [feedbackPreferenceRows] = await conn.query(`
    SELECT enabled, prompt_after_generation, capture_system_notices, coach_enabled, coaching_mode,
      training_reminders, quiet_hours_start, quiet_hours_end, sensitive_mode, retention_days,
      adaptive_interventions_enabled, fade_out_enabled, research_mode_enabled, allow_experimental_interventions, research_design,
      DATE_FORMAT(events_cleared_at, '%Y-%m-%d %H:%i:%s') AS events_cleared_at
    FROM feedback_preferences
    WHERE id = 1
    LIMIT 1
  `)
  const [feedbackEventRows] = await conn.query(`
    SELECT event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM feedback_events
    ORDER BY id ASC
  `)
  const presets = await loadPresets(conn)
  const [smartViewRows] = await conn.query(
    'SELECT id, name, description, rule_json, created_at, updated_at FROM smart_views ORDER BY id ASC',
  )

  const categoryBackupIdById = new Map(
    categoryRows.map((category) => [Number(category.id), `category-${category.id}`]),
  )
  const categories = categoryRows.map((category) => ({
    backupId: categoryBackupIdById.get(Number(category.id)),
    name: category.name,
    parentBackupId: category.parent_id === null
      ? null
      : categoryBackupIdById.get(Number(category.parent_id)) ?? null,
    sortOrder: Number(category.sort_order ?? 0),
  }))
  const groupBackupIdById = new Map(
    groupRows.map((group) => [Number(group.id), `group-${group.id}`]),
  )
  const customFieldBackup = createCustomFieldBackupMapper(groupRows, itemRows, groupBackupIdById)
  const itemIdToBackupId = customFieldBackup.itemIdToBackupId
  const materialRelationBackup = await loadMaterialRelationBackup(conn, itemIdToBackupId)
  const smartViewBackupIdById = new Map(
    smartViewRows.map((view) => [Number(view.id), `smart-view-${view.id}`]),
  )
  const groupsById = new Map(groupRows.map((group) => {
    return [Number(group.id), {
        backupId: groupBackupIdById.get(Number(group.id)),
        name: group.name,
        categoryBackupId: group.category_id === null
          ? null
          : categoryBackupIdById.get(Number(group.category_id)) ?? null,
        sortOrder: Number(group.sort_order ?? 0),
        displayConfig: normalizeGroupDisplayConfig(parseJsonObject(group.display_config_json)),
        fieldSchema: customFieldBackup.schemaForGroup(group.id),
        items: [],
      }]
  }))
  const assetsByItemId = new Map()
  const sourceArtifactBackup = await loadMaterialSourceArtifactBackup(conn, assetMode === 'path' && zipFiles ? { addArtifact: (artifactPath, content) => addBackupZipEntry(zipFiles, artifactPath, content) } : {})
  const readingStateByItemId = new Map(readingStateRows.map((state) => [Number(state.item_id), state]))
  const readingAnnotationsByItemId = new Map()
  for (const annotation of readingAnnotationRows) {
    const itemId = Number(annotation.item_id)
    const current = readingAnnotationsByItemId.get(itemId) ?? []
    current.push({
      annotationType: annotation.annotation_type,
      startOffset: Number(annotation.start_offset ?? 0),
      endOffset: Number(annotation.end_offset ?? 0),
      excerpt: annotation.excerpt ?? '',
      note: annotation.note ?? '',
      color: annotation.color ?? '',
      createdAt: annotation.created_at,
      updatedAt: annotation.updated_at,
    })
    readingAnnotationsByItemId.set(itemId, current)
  }
  // 中文注释：所有数据库行已装入内存后立即释放一致性快照，媒体文件 I/O 不再长期占用事务和 undo 历史。
  await options.releaseSnapshot?.()
  const warnings = []
  let assetBytes = 0
  const readBackupFile = createBackupFileReader({
    assetMode,
    warnings,
    onBytes: (bytes) => { assetBytes += bytes },
  })

  const backupAsset = async (asset) => {
    if (assetMode === 'omit') return null
    const content = await readBackupFile(asset.file_path, asset.file_name)
    if (!content) return null
    const thumbnailContent = asset.thumbnail_path
      ? await readBackupFile(asset.thumbnail_path, `${asset.file_name} 缩略图`)
      : null
    const contentHash = `${asset.content_hash ?? ''}`.trim() || sha256(content)
    const baseAsset = {
      fileName: asset.file_name,
      mimeType: asset.mime_type,
      fileSize: Number(asset.file_size),
      contentHash,
      sortOrder: Number(asset.sort_order),
    }
    if (thumbnailContent) {
      baseAsset.thumbnailMimeType = asset.thumbnail_mime_type
      baseAsset.thumbnailSize = Number(asset.thumbnail_size ?? thumbnailContent.length)
    }
    if (assetMode === 'path') {
      const assetPath = backupAssetArchivePath({ ...asset, content_hash: contentHash }, content)
      await addBackupZipEntry(zipFiles, assetPath, content)
      if (!thumbnailContent) return { ...baseAsset, assetPath }
      const thumbnailContentHash = sha256(thumbnailContent)
      const thumbnailAssetPath = backupAssetArchivePath({
        content_hash: thumbnailContentHash,
        mime_type: asset.thumbnail_mime_type,
      }, thumbnailContent)
      await addBackupZipEntry(zipFiles, thumbnailAssetPath, thumbnailContent)
      return { ...baseAsset, assetPath, thumbnailAssetPath }
    }
    return {
      ...baseAsset,
      dataBase64: content.toString('base64'),
      ...(thumbnailContent ? { thumbnailDataBase64: thumbnailContent.toString('base64') } : {}),
    }
  }

  const backgroundAssets = []
  for (const asset of backgroundAssetRows) {
    const savedAsset = await backupAsset({ ...asset, sort_order: 0 })
    if (!savedAsset) continue
    backgroundAssets.push({
      backupId: `background-${asset.id}`,
      title: asset.title,
      ...savedAsset,
      palette: normalizeBackgroundPalette(asset.palette_json),
      tags: parseJsonStringArray(asset.tags_json),
      enabled: Number(asset.enabled) !== 0,
      weight: Number(asset.weight ?? 1),
      motionPreset: normalizeBackgroundMotionPreset(asset.motion_preset),
      createdAt: asset.created_at,
      updatedAt: asset.updated_at,
    })
  }

  for (const asset of assetRows) {
    const itemId = Number(asset.item_id)
    const savedAsset = await backupAsset(asset)
    if (!savedAsset) continue
    const current = assetsByItemId.get(itemId) ?? []
    current.push(savedAsset)
    assetsByItemId.set(itemId, current)
  }

  for (const item of itemRows) {
    const itemId = Number(item.id)
    const backupId = itemIdToBackupId.get(itemId)
    const readingState = readingStateByItemId.get(itemId)
    const readingAnnotations = readingAnnotationsByItemId.get(itemId) ?? []
    const assets = assetsByItemId.get(itemId) ?? []
    const sourceArtifacts = sourceArtifactBackup.artifactsByItemId.get(itemId) ?? []
    groupsById.get(Number(item.group_id))?.items.push({
      backupId,
      itemType: item.item_type || 'text',
      title: item.title,
      value: losslessBackupMaterialValue(item.value, assets, sourceArtifactBackup.latestArtifactByItemId.get(itemId)),
      tags: parseJsonStringArray(item.tags_json),
      enabled: Number(item.enabled) !== 0,
      weight: Number(item.weight ?? 1),
      contentHash: item.content_hash,
      note: item.note ?? null,
      favorite: Number(item.favorite ?? 0) !== 0,
      pinned: Number(item.pinned ?? 0) !== 0,
      sourceMeta: parseJsonObject(item.source_meta_json),
      sourceArtifacts,
      customFields: customFieldBackup.valuesForItem(item),
      assets,
      ...((readingState || readingAnnotations.length) ? {
        reading: {
          status: readingState?.status ?? 'unread',
          progress: Number(readingState?.progress ?? 0),
          positionOffset: Number(readingState?.position_offset ?? 0),
          positionLabel: readingState?.position_label ?? '',
          summary: readingState?.summary ?? '',
          reviewQuestions: parseJsonStringArray(readingState?.review_questions_json),
          insightsHash: readingState?.insights_hash ?? null,
          lastReadAt: readingState?.last_read_at ?? null,
          completedAt: readingState?.completed_at ?? null,
          annotations: readingAnnotations,
        },
      } : {}),
    })
  }

  const defaultGroupName =
    groupRows.find((group) => Number(group.id) === Number(settings.defaultGroupId))?.name ?? null

  const quoteItemsByGroupId = new Map()
  for (const item of quoteItemRows) {
    const groupId = Number(item.group_id)
    const current = quoteItemsByGroupId.get(groupId) ?? []
    current.push({
      value: item.value,
      tags: parseJsonStringArray(item.tags_json),
      enabled: Number(item.enabled) !== 0,
      weight: Number(item.weight ?? 1),
      pinned: Number(item.pinned) !== 0,
      clickCount: Number(item.click_count ?? 0),
      lastClickedAt: item.last_clicked_at ?? null,
    })
    quoteItemsByGroupId.set(groupId, current)
  }
  const quoteGroups = quoteGroupRows.map((group) => ({
    name: group.name,
    items: quoteItemsByGroupId.get(Number(group.id)) ?? [],
  }))

  const historyAssetsById = new Map(
    historyAssetRows.map((asset) => [Number(asset.id), asset]),
  )
  const historyIdToBackupId = new Map()
  const history = []
  for (const row of historyRows) {
    const historyId = Number(row.id)
    const backupId = `history-${historyId}`
    historyIdToBackupId.set(historyId, backupId)
    let resultItemKeys = []
    let media = null
    if (row.result_payload) {
      try {
        const payload = JSON.parse(row.result_payload)
        resultItemKeys = Array.isArray(payload?.sequence)
          ? payload.sequence
              .map((itemId) => itemIdToBackupId.get(Number(itemId)))
              .filter(Boolean)
          : []
        if (assetMode !== 'omit' && Array.isArray(payload?.sequence) && payload?.items) {
          const mediaItems = []
          const sourceKeyByItemId = new Map()
          for (const itemId of [...new Set(payload.sequence.map(Number))]) {
            const item = payload.items[String(itemId)]
            if (!item) continue
            const sourceKey = `history-${historyId}-item-${itemId}`
            sourceKeyByItemId.set(itemId, sourceKey)
            const mediaAssets = []
            for (const assetId of item.assetIds ?? []) {
              const sourceAsset = historyAssetsById.get(Number(assetId))
              if (!sourceAsset) continue
              const savedAsset = await backupAsset(sourceAsset)
              if (savedAsset) mediaAssets.push(savedAsset)
            }
            mediaItems.push({
              sourceKey,
              itemType: item.itemType || 'text',
              title: item.title ?? null,
              text: item.text ?? '',
              assets: mediaAssets,
            })
          }
          media = {
            sequence: payload.sequence
              .map((itemId) => sourceKeyByItemId.get(Number(itemId)))
              .filter(Boolean),
            items: mediaItems,
          }
        }
      } catch {
        warnings.push(`历史媒体数据无法解析：${row.source_label ?? row.group_name ?? historyId}`)
      }
    }
    history.push({
      backupId,
      groupName: row.group_name,
      sourceLabel: row.source_label,
      resultName: row.result_name,
      resultSet: Number(row.result_set ?? 0) !== 0,
      countRequested: Number(row.count_requested),
      allowRepeat: Number(row.allow_repeat) !== 0,
      outputFormat: row.output_format,
      includeIndex: Number(row.include_index) !== 0,
      result: row.result,
      resultItemKeys,
      media,
      favorite: Number(row.favorite ?? 0) !== 0,
      ruleSnapshot: parseJsonObject(row.rule_snapshot),
      createdAt: row.created_at,
    })
  }

  const planIdToBackupId = new Map(
    memoryPlanRows.map((plan) => [Number(plan.id), `memory-plan-${plan.id}`]),
  )
  const cardIdToBackupId = new Map(
    memoryCardRows.map((card) => [Number(card.id), `memory-card-${card.id}`]),
  )
  const reviewIdToBackupId = new Map(
    memoryReviewRows.map((review) => [Number(review.id), `memory-review-${review.id}`]),
  )
  const memoryCards = []
  for (const card of memoryCardRows) {
    const snapshot = parseJsonObject(card.snapshot_json)
    const snapshotItem = snapshot.item && typeof snapshot.item === 'object' ? snapshot.item : null
    const mediaAssets = []
    for (const assetId of Array.isArray(snapshotItem?.assetIds) ? snapshotItem.assetIds : []) {
      const sourceAsset = historyAssetsById.get(Number(assetId))
      if (!sourceAsset) continue
      const savedAsset = await backupAsset(sourceAsset)
      if (savedAsset) mediaAssets.push(savedAsset)
    }
    const savedCard = {
      backupId: cardIdToBackupId.get(Number(card.id)),
      historyBackupId: historyIdToBackupId.get(Number(card.history_id)),
      sourceItemBackupId: card.source_item_id === null
        ? null
        : itemIdToBackupId.get(Number(card.source_item_id)) ?? null,
      itemKey: card.item_key,
      position: Number(card.position),
      front: card.front,
      answer: card.answer,
      hint: card.hint ?? '',
      explanation: card.explanation ?? '',
      sourceRevision: card.source_revision === null ? null : Number(card.source_revision),
      sourceCheckedRevision: card.source_checked_revision === null ? null : Number(card.source_checked_revision),
      sourceHash: card.source_hash ?? null,
      sourceCheckedHash: card.source_checked_hash ?? null,
      snapshotItem: snapshotItem ? { ...snapshotItem, assetIds: undefined } : null,
      mediaAssets,
    }
    if (savedCard.historyBackupId) memoryCards.push(savedCard)
  }
  const memoryPlans = memoryPlanRows
    .map((plan) => ({
      backupId: planIdToBackupId.get(Number(plan.id)),
      historyBackupId: historyIdToBackupId.get(Number(plan.history_id)),
      cardBackupId: plan.card_id === null ? null : cardIdToBackupId.get(Number(plan.card_id)) ?? null,
      enabled: Number(plan.enabled) !== 0,
      state: plan.state,
      difficulty: Number(plan.difficulty),
      stabilityDays: Number(plan.stability_days),
      desiredRetention: Number(plan.desired_retention),
      reviewCount: Number(plan.review_count),
      lapseCount: Number(plan.lapse_count),
      lastReviewedAt: plan.last_reviewed_at,
      dueAt: plan.due_at,
      algorithmVersion: plan.algorithm_version,
      createdAt: plan.created_at,
      updatedAt: plan.updated_at,
    }))
    .filter((plan) => plan.historyBackupId)
  const memoryReviews = memoryReviewRows
    .map((review) => ({
      backupId: reviewIdToBackupId.get(Number(review.id)),
      planBackupId: planIdToBackupId.get(Number(review.plan_id)),
      historyBackupId: historyIdToBackupId.get(Number(review.history_id)),
      stage: Number(review.stage),
      intervalMinutes: Number(review.interval_minutes),
      intervalLabel: review.interval_label,
      dueAt: review.due_at,
      status: review.status,
      reviewedAt: review.reviewed_at,
      postponedUntil: review.postponed_until,
      createdAt: review.created_at,
      updatedAt: review.updated_at,
    }))
    .filter((review) => review.planBackupId && review.historyBackupId)
  const memoryReviewLogs = memoryLogRows
    .map((log) => ({
      requestId: log.request_id,
      planBackupId: planIdToBackupId.get(Number(log.plan_id)),
      reviewBackupId: log.review_id === null ? null : reviewIdToBackupId.get(Number(log.review_id)),
      nextReviewBackupId:
        log.next_review_id === null ? null : reviewIdToBackupId.get(Number(log.next_review_id)),
      historyBackupId: historyIdToBackupId.get(Number(log.history_id)),
      rating: log.rating,
      elapsedDays: Number(log.elapsed_days),
      previousState: log.previous_state,
      previousDifficulty: Number(log.previous_difficulty),
      previousStabilityDays: Number(log.previous_stability_days),
      previousReviewCount: Number(log.previous_review_count),
      previousLapseCount: Number(log.previous_lapse_count),
      previousDueAt: log.previous_due_at,
      nextState: log.next_state,
      nextDifficulty: Number(log.next_difficulty),
      nextStabilityDays: Number(log.next_stability_days),
      nextDueAt: log.next_due_at,
      undone: Number(log.undone) !== 0,
      reviewedAt: log.reviewed_at,
    }))
    .filter((log) => log.planBackupId && log.historyBackupId)

  const backupSettings = {
    ...settings,
    generationSourceScope: backupGenerationSourceScope(
      settings.generationSourceScope,
      categoryBackupIdById,
      groupBackupIdById,
      smartViewBackupIdById,
    ),
  }
  const backupPresets = presets.map((preset) => ({
    ...preset,
    sourceScope: backupGenerationSourceScope(
      preset.sourceScope,
      categoryBackupIdById,
      groupBackupIdById,
      smartViewBackupIdById,
    ),
  }))
  const smartViews = smartViewRows.map((view) => {
    const rule = normalizeSmartViewRule(parseJsonObject(view.rule_json))
    return {
      backupId: smartViewBackupIdById.get(Number(view.id)),
      name: view.name,
      description: view.description ?? '',
      rule: {
        ...rule,
        groupBackupIds: rule.groupIds.map((groupId) => groupBackupIdById.get(groupId)).filter(Boolean),
        groupIds: undefined,
      },
      createdAt: view.created_at,
      updatedAt: view.updated_at,
    }
  })
  const learningSessionBackupIdById = new Map(
    learningSessionRows.map((session) => [Number(session.id), `learning-session-${session.id}`]),
  )
  const sourceBackupId = (sourceType, sourceId) => {
    if (sourceId === null || sourceId === undefined) return null
    if (sourceType === 'material' || sourceType === 'reading') return itemIdToBackupId.get(Number(sourceId)) ?? null
    if (sourceType === 'history' || sourceType === 'memory') return historyIdToBackupId.get(Number(sourceId)) ?? null
    return null
  }
  const learningSessions = learningSessionRows.map((session) => ({
    backupId: learningSessionBackupIdById.get(Number(session.id)),
    methodId: session.method_id,
    methodVersion: Number(session.method_version),
    sourceType: session.source_type,
    sourceBackupId: sourceBackupId(session.source_type, session.source_id),
    sourceTitle: session.source_title,
    goal: session.goal,
    durationMinutes: Number(session.duration_minutes),
    status: session.status,
    currentStep: Number(session.current_step),
    steps: parseJsonArray(session.steps_json),
    startedAt: session.started_at,
    completedAt: session.completed_at,
    nextReviewAt: session.next_review_at,
    reviewIntervalDays: session.review_interval_days === null ? null : Number(session.review_interval_days),
    reviewedBySessionBackupId: session.reviewed_by_session_id === null
      ? null
      : learningSessionBackupIdById.get(Number(session.reviewed_by_session_id)) ?? null,
    createdAt: session.created_at,
    updatedAt: session.updated_at,
  }))
  const learningAttempts = learningAttemptRows.map((attempt) => ({
    sessionBackupId: learningSessionBackupIdById.get(Number(attempt.session_id)),
    stepKey: attempt.step_key,
    actionType: attempt.action_type,
    objectType: attempt.object_type,
    objectBackupId: sourceBackupId(attempt.object_type, attempt.object_id),
    response: attempt.response_text ?? '',
    score: attempt.score === null ? null : Number(attempt.score),
    confidence: attempt.confidence === null ? null : Number(attempt.confidence),
    usedHint: Number(attempt.used_hint) !== 0,
    errorType: attempt.error_type ?? '',
    durationMs: Number(attempt.duration_ms ?? 0),
    feedback: parseJsonObject(attempt.feedback_json),
    createdAt: attempt.created_at,
  })).filter((attempt) => attempt.sessionBackupId)
  const feedbackPreferences = feedbackPreferenceRows[0] ? {
    ...feedbackSettingsFromRow(feedbackPreferenceRows[0]),
    eventsClearedAt: feedbackPreferenceRows[0].events_cleared_at,
  } : null
  const feedbackEvents = feedbackEventRows.map((event) => {
    const meta = parseJsonObject(event.meta_json) ?? {}
    const historyBackupId = Number.isInteger(Number(meta.historyId))
      ? historyIdToBackupId.get(Number(meta.historyId)) ?? null
      : null
    if (historyBackupId) {
      delete meta.historyId
      meta.historyBackupId = historyBackupId
    }
    return {
      id: event.event_uid,
      context: event.context,
      phase: event.phase,
      source: event.source,
      loopId: event.loop_uid,
      label: event.label,
      value: event.value,
      reason: event.reason,
      note: event.note,
      meta,
      createdAt: event.created_at,
    }
  })
  return {
    version: assetMode === 'path' ? 13 : 11,
    exportedAt: new Date().toISOString(), includesMedia: assetMode !== 'omit',
    assetBytes,
    warnings,
    defaultGroupName,
    settings: backupSettings,
    categories,
    groups: [...groupsById.values()],
    quoteGroups,
    backgroundAssets,
    presets: backupPresets,
    smartViews,
    history,
    memoryCards,
    memoryPlans,
    memoryReviews,
    memoryReviewLogs,
    learningSessions,
    learningAttempts,
    feedbackPreferences,
    feedbackEvents,
    ...materialRelationBackup,
  }
}

async function restoreBackupData(conn, backup, options = {}) {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup) || !Array.isArray(backup.groups)) {
    throw new Error('备份文件格式不正确')
  }
  const collectionFields = [
    'backgroundAssets', 'categories', 'feedbackEvents', 'groups', 'history', 'learningAttempts',
    'learningSessions', 'memoryCards', 'memoryPlans', 'memoryReviewLogs', 'memoryReviews', 'presets',
    'quoteGroups', 'smartViews',
  ]
  for (const field of collectionFields) {
    if (backup[field] !== undefined && !Array.isArray(backup[field])) {
      throw new Error(`备份字段 ${field} 格式不正确`)
    }
  }
  for (const group of backup.groups) {
    if (!group || typeof group !== 'object' || Array.isArray(group) || (group.items !== undefined && !Array.isArray(group.items))) {
      throw new Error('备份素材库结构不正确')
    }
  }
  for (const group of Array.isArray(backup.quoteGroups) ? backup.quoteGroups : []) {
    if (!group || typeof group !== 'object' || Array.isArray(group) || (group.items !== undefined && !Array.isArray(group.items))) {
      throw new Error('备份语录库结构不正确')
    }
  }
  const restoreFallbackDateTime = new Date().toISOString().slice(0, 19).replace('T', ' ')

  const writtenPaths = []
  const readAssetBuffer = options.readAssetBuffer ?? (async () => null)
  const backupAssetBuffer = async (asset) => {
    if (asset?.dataBase64) return Buffer.from(`${asset.dataBase64}`.replace(/^data:[^;]+;base64,/, ''), 'base64')
    if (asset?.assetPath) return readAssetBuffer(asset)
    return null
  }
  const backupAssetThumbnailBuffer = async (asset) => {
    if (asset?.thumbnailDataBase64) return Buffer.from(`${asset.thumbnailDataBase64}`.replace(/^data:[^;]+;base64,/, ''), 'base64')
    if (asset?.thumbnailAssetPath) {
      try {
        return await readAssetBuffer({
          ...asset,
          fileName: `${asset?.fileName ?? '图片'} 缩略图`,
          assetPath: asset.thumbnailAssetPath,
        })
      } catch {
        return null
      }
    }
    return null
  }
  const requireBackupAssetBuffer = async (asset) => {
    const buffer = await backupAssetBuffer(asset)
    if (!buffer?.length) {
      throw new Error(`备份缺少图片数据：${asset?.fileName ?? asset?.assetPath ?? '未知图片'}`)
    }
    const thumbnailBuffer = await backupAssetThumbnailBuffer(asset)
    return {
      buffer,
      thumbnailBuffer,
      asset,
    }
  }

  const assetsToValidate = [
    ...backup.groups.flatMap((group) => (group.items ?? []).flatMap((item) => item?.assets ?? [])),
    ...(backup.backgroundAssets ?? []),
    ...(backup.history ?? []).flatMap((entry) => entry?.media?.items?.flatMap((item) => item?.assets ?? []) ?? []),
    ...(backup.memoryCards ?? []).flatMap((card) => card?.mediaAssets ?? []),
  ]
  for (const asset of assetsToValidate) {
    const restoredAsset = await requireBackupAssetBuffer(asset)
    decodeBackupImageBuffer(restoredAsset.asset, restoredAsset.buffer, restoredAsset.thumbnailBuffer)
  }

  // 中文注释：结构、图片格式、大小与哈希全部通过后才读取旧清单并开启破坏性事务。
  const [oldAssetRows] = await conn.query(`
    SELECT file_path FROM material_assets
    UNION
    SELECT thumbnail_path AS file_path FROM material_assets WHERE thumbnail_path IS NOT NULL
    UNION
    SELECT file_path FROM generation_history_assets
    UNION
    SELECT thumbnail_path AS file_path FROM generation_history_assets WHERE thumbnail_path IS NOT NULL
    UNION
    SELECT file_path FROM background_assets
    UNION
    SELECT thumbnail_path AS file_path FROM background_assets WHERE thumbnail_path IS NOT NULL
  `)
  const oldFilePaths = oldAssetRows.map((row) => row.file_path)

  let committed = false
  await conn.beginTransaction()
  try {
    await conn.query('DELETE FROM item_tags')
    await resetMaterialRelationBackupData(conn)
    await conn.query('DELETE FROM generation_history')
    await conn.query('DELETE FROM material_items')
    await conn.query('DELETE FROM generation_presets')
    await conn.query('DELETE FROM smart_views')
    await conn.query('DELETE FROM material_groups')
    await conn.query('UPDATE material_categories SET parent_id = NULL')
    await conn.query('DELETE FROM material_categories')
    await conn.query('DELETE FROM background_assets')
    await conn.query('DELETE FROM quote_items')
    await conn.query('DELETE FROM quote_groups')
    await conn.query('DELETE FROM learning_sessions')
    await conn.query('DELETE FROM feedback_events')
    await conn.query('DELETE FROM feedback_preferences')

    const usedNames = new Set()
    const categoryKeyToId = new Map()
    const groupNameToId = new Map()
    const itemKeyToId = new Map()
    const pendingGroupFieldSchemas = []
    const pendingItemCustomFields = []
    const historyKeyToId = new Map()
    const historyCandidatesByKey = new Map()
    const groups = backup.groups.length ? backup.groups : [{ name: '默认素材库', items: [] }]

    const categories = Array.isArray(backup.categories) ? backup.categories : []
    const restoredCategories = []
    for (const category of categories) {
      const categoryName = `${category.name ?? ''}`.trim() || '未命名分类'
      const [result] = await conn.execute(
        'INSERT INTO material_categories (name, parent_id, sort_order) VALUES (?, NULL, ?)',
        [categoryName, Math.max(0, Math.floor(Number(category.sortOrder ?? 0)))],
      )
      const categoryId = Number(result.insertId)
      if (!categoryKeyToId.has(categoryName)) categoryKeyToId.set(categoryName, categoryId)
      if (category.backupId) categoryKeyToId.set(`${category.backupId}`.trim(), categoryId)
      restoredCategories.push({ category, categoryId })
    }
    const requestedCategoryParents = new Map(restoredCategories.map(({ category, categoryId }) => [
      categoryId,
      category.parentBackupId
        ? (categoryKeyToId.get(`${category.parentBackupId}`.trim()) ?? null)
        : null,
    ]))
    // 在写入外键前校验完整父链，损坏备份不能把分类树恢复成循环结构。
    for (const categoryId of requestedCategoryParents.keys()) {
      const seen = new Set()
      let currentId = categoryId
      while (currentId !== null) {
        if (seen.has(currentId)) throw new Error('备份中的素材分类层级存在循环')
        seen.add(currentId)
        currentId = requestedCategoryParents.get(currentId) ?? null
      }
    }
    for (const [categoryId, parentId] of requestedCategoryParents) {
      if (parentId !== null) {
        await conn.execute('UPDATE material_categories SET parent_id = ? WHERE id = ?', [parentId, categoryId])
      }
    }

    for (const group of groups) {
      const groupName = uniqueGroupName(group.name, usedNames)
      const displayConfig = normalizeGroupDisplayConfig(group.displayConfig)
      const fieldSchema = normalizeMaterialFieldSchema(group.fieldSchema)
      const categoryId = categoryKeyToId.get(`${group.categoryBackupId ?? group.categoryName ?? ''}`.trim()) ?? null
      const [result] = await conn.execute(
        'INSERT INTO material_groups (name, category_id, sort_order, display_config_json, field_schema_json) VALUES (?, ?, ?, ?, ?)',
        [
          groupName,
          categoryId,
          Math.max(0, Math.floor(Number(group.sortOrder ?? 0))),
          JSON.stringify(displayConfig),
          JSON.stringify(fieldSchema),
        ],
      )
      const groupId = Number(result.insertId)
      pendingGroupFieldSchemas.push({ groupId, fieldSchema: group.fieldSchema })
      groupNameToId.set(group.name, groupId)
      groupNameToId.set(groupName, groupId)
      if (group.backupId) groupNameToId.set(`${group.backupId}`.trim(), groupId)

      const items = Array.isArray(group.items) ? group.items : []
      for (const [itemIndex, item] of items.entries()) {
        const backupAssets = Array.isArray(item.assets) ? item.assets : []
        const value = losslessBackupMaterialValue(item.value, backupAssets)
        if (!value && !backupAssets.length && backup.includesMedia !== false) continue // 不含媒体的备份仍保留条目元数据。

        const itemType = `${item.itemType ?? 'text'}`.trim() || 'text'
        const [itemResult] = await conn.execute(
          `INSERT INTO material_items
            (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
             note, favorite, pinned, source_meta_json, custom_fields_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            groupId,
            itemType,
            optionalTitle(item.title),
            value,
            tagsJsonFromBackup(item.tags, item.title, value),
            item.enabled === false ? 0 : 1,
            normalizedWeight(item.weight ?? 1),
            `${item.contentHash ?? ''}`.trim() || null,
            `${item.note ?? ''}`.trim().slice(0, 2000) || null,
            item.favorite ? 1 : 0,
            item.pinned ? 1 : 0,
            jsonText(item.sourceMeta),
            JSON.stringify(normalizeCustomFieldValues(fieldSchema, item.customFields)),
          ],
        )
        const itemId = Number(itemResult.insertId)
        const backupId = `${item.backupId ?? `legacy-${group.name}-${itemIndex}`}`.trim()
        itemKeyToId.set(backupId, itemId)
        pendingItemCustomFields.push({ itemId, groupId, customFields: item.customFields })

        const reading = item.reading && typeof item.reading === 'object' && !Array.isArray(item.reading)
          ? item.reading
          : null
        if (reading) {
          const status = ['unread', 'reading', 'read'].includes(reading.status) ? reading.status : 'unread'
          const progress = Math.max(0, Math.min(1, Number(reading.progress) || 0))
          await conn.execute(
            `INSERT INTO material_reading_states
               (item_id, status, progress, position_offset, position_label, summary,
                review_questions_json, insights_hash, last_read_at, completed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              itemId,
              status,
              progress,
              Math.max(0, Math.floor(Number(reading.positionOffset) || 0)),
              `${reading.positionLabel ?? ''}`.trim().slice(0, 200) || null,
              `${reading.summary ?? ''}`.trim() || null,
              JSON.stringify((Array.isArray(reading.reviewQuestions) ? reading.reviewQuestions : [])
                .map((question) => `${question}`.trim()).filter(Boolean).slice(0, 20)),
              `${reading.insightsHash ?? ''}`.trim().slice(0, 64) || null,
              normalizedBackupDateTime(reading.lastReadAt),
              status === 'read' ? normalizedBackupDateTime(reading.completedAt) : null,
            ],
          )
          for (const annotation of (Array.isArray(reading.annotations) ? reading.annotations : []).slice(0, 20_000)) {
            const annotationType = ['highlight', 'note', 'bookmark'].includes(annotation?.annotationType)
              ? annotation.annotationType
              : 'highlight'
            const startOffset = Math.min(value.length, Math.max(0, Math.floor(Number(annotation?.startOffset) || 0)))
            const endOffset = annotationType === 'bookmark'
              ? startOffset
              : Math.min(value.length, Math.max(startOffset, Math.floor(Number(annotation?.endOffset) || startOffset)))
            await conn.execute(
              `INSERT INTO material_reading_annotations
                 (item_id, annotation_type, start_offset, end_offset, excerpt, note, color, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                itemId,
                annotationType,
                startOffset,
                endOffset,
                annotationType === 'bookmark' ? null : value.slice(startOffset, endOffset),
                `${annotation?.note ?? ''}`.trim().slice(0, 10_000) || null,
                `${annotation?.color ?? ''}`.trim().slice(0, 20) || null,
                normalizedBackupDateTime(annotation?.createdAt) ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
                normalizedBackupDateTime(annotation?.updatedAt) ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
              ],
            )
          }
        }

        for (const [assetIndex, asset] of backupAssets.entries()) {
          const restoredAsset = await requireBackupAssetBuffer(asset)
          const image = decodeBackupImageBuffer(restoredAsset.asset, restoredAsset.buffer, restoredAsset.thumbnailBuffer)
          const savedAsset = await saveMaterialAsset(
            itemId,
            image,
            Number.isFinite(Number(asset.sortOrder)) ? Number(asset.sortOrder) : assetIndex,
          )
          writtenPaths.push(...assetStoredPaths(savedAsset))
          await conn.execute(
            `INSERT INTO material_assets
              (item_id, asset_type, file_name, file_path, mime_type, file_size, content_hash,
               source_meta_json, thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            materialAssetInsertValues(savedAsset),
          )
        }
        await restoreMaterialSourceArtifactBackup(conn, itemId, item.sourceArtifacts, value, { readArtifactJson: options.readSourceArtifactJson })
      }
    }

    const restoredFieldSchemas = new Map()
    for (const pending of pendingGroupFieldSchemas) {
      const restored = restoreFieldSchemaFromBackup(pending.fieldSchema, groupNameToId)
      restoredFieldSchemas.set(pending.groupId, restored)
      await conn.execute('UPDATE material_groups SET field_schema_json = ? WHERE id = ?', [JSON.stringify(restored), pending.groupId])
    }
    for (const pending of pendingItemCustomFields) {
      const schema = restoredFieldSchemas.get(pending.groupId) ?? normalizeMaterialFieldSchema({})
      await conn.execute('UPDATE material_items SET custom_fields_json = ? WHERE id = ?', [
        JSON.stringify(restoreCustomFieldValuesFromBackup(pending.customFields, schema, itemKeyToId)),
        pending.itemId,
      ])
    }

    await restoreMaterialRelationBackup(conn, backup, {
      itemKeyToId,
      pendingItemCustomFields,
      restoredFieldSchemas,
    })

    await conn.query(
      "UPDATE material_items SET content_hash = SHA2(CONCAT('text:', value), 256) WHERE item_type = 'text' AND (content_hash IS NULL OR content_hash = '')",
    )

    const smartViewKeyToId = new Map()
    const smartViewNames = new Set()
    for (const [index, view] of (Array.isArray(backup.smartViews) ? backup.smartViews : []).entries()) {
      const baseName = `${view.name ?? ''}`.trim() || `智能集合 ${index + 1}`
      const name = uniqueGroupName(baseName, smartViewNames)
      const sourceRule = view.rule && typeof view.rule === 'object' && !Array.isArray(view.rule) ? view.rule : {}
      const groupKeys = Array.isArray(sourceRule.groupBackupIds)
        ? sourceRule.groupBackupIds
        : Array.isArray(sourceRule.groupIds) ? sourceRule.groupIds.map((id) => `group-${id}`) : []
      const rule = normalizeSmartViewRule({
        ...sourceRule,
        groupIds: groupKeys.map((key) => groupNameToId.get(`${key}`.trim())).filter(Boolean),
      })
      const [result] = await conn.execute(
        `INSERT INTO smart_views (name, description, rule_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [
          name,
          `${view.description ?? ''}`.trim().slice(0, 500) || null,
          JSON.stringify(rule),
          normalizedBackupDateTime(view.createdAt) ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
          normalizedBackupDateTime(view.updatedAt) ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
        ],
      )
      const smartViewId = Number(result.insertId)
      smartViewKeyToId.set(`${view.backupId ?? `smart-view-${index + 1}`}`.trim(), smartViewId)
    }

    const firstGroupId = [...groupNameToId.values()][0] ?? null
    const restoredSettings = {
      ...DEFAULT_SETTINGS,
      ...backup.settings,
      defaultGroupId: groupNameToId.get(backup.defaultGroupName) ?? firstGroupId,
      generationSourceScope: restoreGenerationSourceScope(
        backup.settings?.generationSourceScope,
        categoryKeyToId,
        groupNameToId,
        smartViewKeyToId,
      ),
    }
    await saveSettingsToDb(conn, restoredSettings)

    const presets = Array.isArray(backup.presets) ? backup.presets : []
    for (const preset of presets) {
      const name = `${preset.name ?? ''}`.trim()
      if (!name) continue
      const countRequested = Math.min(
        MAX_GENERATION_COUNT,
        Math.max(1, Number(preset.countRequested) || 1),
      )
      await conn.execute(
        `
        INSERT INTO generation_presets
          (name, count_requested, allow_repeat, output_format, output_template, include_index, source_scope_json)
        VALUES
          (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          count_requested = VALUES(count_requested),
          allow_repeat = VALUES(allow_repeat),
          output_format = VALUES(output_format),
          output_template = VALUES(output_template),
          include_index = VALUES(include_index),
          source_scope_json = VALUES(source_scope_json)
        `,
        [
          name,
          countRequested,
          preset.allowRepeat ? 1 : 0,
          preset.outputFormat || 'lines',
          preset.outputTemplate || '',
          preset.includeIndex ? 1 : 0,
          preset.sourceScope
            ? JSON.stringify(restoreGenerationSourceScope(preset.sourceScope, categoryKeyToId, groupNameToId, smartViewKeyToId))
            : null,
        ],
      )
    }

    const backgroundAssets = Array.isArray(backup.backgroundAssets) ? backup.backgroundAssets : []
    for (const asset of backgroundAssets) {
      const restoredAsset = await requireBackupAssetBuffer(asset)
      const image = decodeBackupImageBuffer(restoredAsset.asset, restoredAsset.buffer, restoredAsset.thumbnailBuffer)
      const savedAsset = await saveBackgroundAsset(image)
      writtenPaths.push(...assetStoredPaths(savedAsset))
      await conn.execute(
        `INSERT INTO background_assets
          (title, file_name, file_path, mime_type, file_size, content_hash,
           thumbnail_path, thumbnail_mime_type, thumbnail_size, palette_json, tags_json,
           weight, enabled, motion_preset)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          optionalTitle(asset.title) ?? savedAsset.fileName,
          savedAsset.fileName,
          savedAsset.filePath,
          savedAsset.mimeType,
          savedAsset.fileSize,
          savedAsset.contentHash,
          savedAsset.thumbnailPath,
          savedAsset.thumbnailMimeType,
          savedAsset.thumbnailSize,
          jsonText(normalizeBackgroundPalette(asset.palette)),
          JSON.stringify(normalizeTags(asset.tags)),
          normalizedWeight(asset.weight ?? 1),
          asset.enabled === false ? 0 : 1,
          normalizeBackgroundMotionPreset(asset.motionPreset),
        ],
      )
    }

    const history = Array.isArray(backup.history) ? backup.history : []
    for (const [historyIndex, entry] of history.entries()) {
      if (!`${entry.result ?? ''}`.trim()) continue
      const [historyResult] = await conn.execute(
        `
        INSERT INTO generation_history
          (group_id, source_label, result_name, result_set, count_requested, allow_repeat, output_format, include_index, result, rule_snapshot, favorite, created_at)
        VALUES
          (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          groupNameToId.get(entry.groupName) ?? null,
          optionalLabel(entry.sourceLabel),
          optionalLabel(entry.resultName),
          entry.resultSet ? 1 : 0,
          Number(entry.countRequested) || 0,
          entry.allowRepeat ? 1 : 0,
          entry.outputFormat || 'lines',
          entry.includeIndex ? 1 : 0,
          entry.result,
          entry.ruleSnapshot
            ? JSON.stringify(remapRuleSnapshotGroupIds(entry.ruleSnapshot, groupNameToId))
            : null,
          entry.favorite ? 1 : 0,
          normalizedBackupDateTime(entry.createdAt)
            ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
        ],
      )
      const historyId = Number(historyResult.insertId)
      const historyBackupId = `${entry.backupId ?? `history-${historyIndex}`}`.trim()
      historyKeyToId.set(historyBackupId, historyId)

      let resultPayload = null
      if (entry.media && Array.isArray(entry.media.sequence) && Array.isArray(entry.media.items)) {
        const sourceIdByKey = new Map()
        const payloadItems = {}
        for (const [mediaIndex, mediaItem] of entry.media.items.entries()) {
          const sourceKey = `${mediaItem.sourceKey ?? `media-${mediaIndex}`}`.trim()
          const sourceItemId = historyId * 100000 + mediaIndex + 1
          sourceIdByKey.set(sourceKey, sourceItemId)
          const assetIds = []
          for (const [assetIndex, asset] of (mediaItem.assets ?? []).entries()) {
            const restoredAsset = await requireBackupAssetBuffer(asset)
            const image = decodeBackupImageBuffer(restoredAsset.asset, restoredAsset.buffer, restoredAsset.thumbnailBuffer)
            const savedAsset = await saveMaterialAsset(
              sourceItemId,
              image,
              Number.isFinite(Number(asset.sortOrder)) ? Number(asset.sortOrder) : assetIndex,
            )
            writtenPaths.push(...assetStoredPaths(savedAsset))
            const [assetResult] = await conn.execute(
              `INSERT INTO generation_history_assets
                (history_id, source_item_id, file_name, file_path, mime_type, file_size,
                 thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              historyAssetInsertValues(historyId, sourceItemId, savedAsset),
            )
            assetIds.push(Number(assetResult.insertId))
          }
          payloadItems[sourceItemId] = {
            itemId: sourceItemId,
            itemType: mediaItem.itemType || 'text',
            title: optionalTitle(mediaItem.title),
            text: `${mediaItem.text ?? ''}`,
            assetIds,
          }
        }
        resultPayload = JSON.stringify({
          version: 2,
          sequence: entry.media.sequence
            .map((sourceKey) => sourceIdByKey.get(`${sourceKey ?? ''}`.trim()))
            .filter(Boolean),
          items: payloadItems,
        })
      } else {
        const resultItemKeys = Array.isArray(entry.resultItemKeys) ? entry.resultItemKeys : []
        const resultItemIds = resultItemKeys
          .map((key) => itemKeyToId.get(`${key ?? ''}`.trim()))
          .filter(Boolean)
        if (resultItemIds.length && resultItemIds.length === resultItemKeys.length) {
          resultPayload = await createHistoryMediaSnapshot(conn, historyId, resultItemIds)
        }
      }
      if (resultPayload) {
        await conn.execute(
          'UPDATE generation_history SET result_payload = ? WHERE id = ?',
          [resultPayload, historyId],
        )
      }
      historyCandidatesByKey.set(historyBackupId, memoryCardCandidatesFromHistory({
        result_name: entry.resultName,
        source_label: entry.sourceLabel,
        group_name: entry.groupName,
        count_requested: entry.countRequested,
        result: entry.result,
        result_payload: resultPayload,
      }))
    }

    if (Array.isArray(backup.quoteGroups)) {
      const quoteGroups = backup.quoteGroups.length
        ? backup.quoteGroups
        : [{ name: '默认语录库', items: [] }]
      const quoteNames = new Set()
      for (const group of quoteGroups) {
        const name = uniqueGroupName(group.name, quoteNames)
        const [groupResult] = await conn.execute('INSERT INTO quote_groups (name) VALUES (?)', [
          name,
        ])
        const quoteGroupId = Number(groupResult.insertId)
        for (const item of Array.isArray(group.items) ? group.items : []) {
          const value = `${item.value ?? ''}`.trim()
          if (!value) continue
          const clickCount = Math.max(0, Math.floor(Number(item.clickCount ?? 0) || 0))
          const lastClickedAt = normalizedBackupDateTime(item.lastClickedAt)
          await conn.execute(
            `INSERT INTO quote_items
              (group_id, value, tags_json, enabled, weight, pinned, click_count, last_clicked_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              quoteGroupId,
              value,
              tagsJsonFromBackup(item.tags, value),
              item.enabled === false ? 0 : 1,
              normalizedWeight(item.weight ?? 1),
              item.pinned ? 1 : 0,
              clickCount,
              lastClickedAt,
            ],
          )
        }
      }
    }

    const memoryCards = Array.isArray(backup.memoryCards) ? backup.memoryCards : []
    const memoryPlans = Array.isArray(backup.memoryPlans) ? backup.memoryPlans : []
    const memoryReviews = Array.isArray(backup.memoryReviews) ? backup.memoryReviews : []
    const memoryReviewLogs = Array.isArray(backup.memoryReviewLogs)
      ? backup.memoryReviewLogs
      : []
    const planKeyToId = new Map()
    const cardKeyToId = new Map()
    const reviewKeyToId = new Map()
    for (const card of memoryCards) {
      const historyKey = `${card.historyBackupId ?? ''}`.trim()
      const historyId = historyKeyToId.get(historyKey)
      if (!historyId) continue
      const position = Math.max(0, Number(card.position) || 0)
      const candidate = historyCandidatesByKey.get(historyKey)?.find((item) => item.position === position)
      if (!candidate) continue
      const sourceItemId = card.sourceItemBackupId
        ? itemKeyToId.get(`${card.sourceItemBackupId}`.trim()) ?? candidate.sourceItemId
        : candidate.sourceItemId
      let snapshot = candidate.snapshot
      if (card.snapshotItem && typeof card.snapshotItem === 'object') {
        const snapshotSourceItemId = Number(sourceItemId)
          || Number(card.snapshotItem.itemId)
          || historyId * 100000 + position + 1
        const assetIds = []
        for (const [assetIndex, asset] of (Array.isArray(card.mediaAssets) ? card.mediaAssets : []).entries()) {
          const restoredAsset = await requireBackupAssetBuffer(asset)
          const image = decodeBackupImageBuffer(restoredAsset.asset, restoredAsset.buffer, restoredAsset.thumbnailBuffer)
          const savedAsset = await saveMaterialAsset(
            snapshotSourceItemId,
            image,
            Number.isFinite(Number(asset.sortOrder)) ? Number(asset.sortOrder) : assetIndex,
          )
          writtenPaths.push(...assetStoredPaths(savedAsset))
          const [assetResult] = await conn.execute(
            `INSERT INTO generation_history_assets
              (history_id, source_item_id, file_name, file_path, mime_type, file_size,
               thumbnail_path, thumbnail_mime_type, thumbnail_size, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            historyAssetInsertValues(historyId, snapshotSourceItemId, savedAsset),
          )
          assetIds.push(Number(assetResult.insertId))
        }
        snapshot = {
          version: 1,
          position,
          item: {
            ...card.snapshotItem,
            itemId: snapshotSourceItemId,
            assetIds,
          },
        }
      }
      const [cardResult] = await conn.execute(
        `INSERT INTO memory_cards
          (history_id, source_item_id, item_key, position, front, answer, hint, explanation,
           snapshot_json, source_revision, source_checked_revision, source_hash, source_checked_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          historyId,
          sourceItemId,
          `${card.itemKey ?? candidate.itemKey}`.slice(0, 80),
          position,
          `${card.front ?? candidate.front}`.trim(),
          `${card.answer ?? candidate.answer}`.trim(),
          `${card.hint ?? ''}`.trim() || null,
          `${card.explanation ?? ''}`.trim() || null,
          JSON.stringify(snapshot),
          card.sourceRevision ?? candidate.sourceRevision ?? null,
          card.sourceCheckedRevision ?? card.sourceRevision ?? candidate.sourceRevision ?? null,
          card.sourceHash ?? candidate.sourceHash ?? null,
          card.sourceCheckedHash ?? card.sourceHash ?? candidate.sourceHash ?? null,
        ],
      )
      cardKeyToId.set(`${card.backupId ?? ''}`.trim(), Number(cardResult.insertId))
    }
    for (const plan of memoryPlans) {
      const historyId = historyKeyToId.get(`${plan.historyBackupId ?? ''}`.trim())
      if (!historyId) continue
      const cardId = plan.cardBackupId
        ? cardKeyToId.get(`${plan.cardBackupId}`.trim()) ?? null
        : null
      const [planResult] = await conn.execute(
        `INSERT INTO memory_plans
          (history_id, card_id, enabled, state, difficulty, stability_days, desired_retention,
           review_count, lapse_count, last_reviewed_at, due_at, algorithm_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          historyId,
          cardId,
          plan.enabled === false ? 0 : 1,
          allowedValue(plan.state, ['learning', 'relearning', 'review'], 'learning'),
          Number(plan.difficulty) || 5,
          Number(plan.stabilityDays) || 1,
          normalizeDesiredRetention(plan.desiredRetention),
          Number(plan.reviewCount) || 0,
          Number(plan.lapseCount) || 0,
          normalizedBackupDateTime(plan.lastReviewedAt),
          normalizedBackupDateTime(plan.dueAt),
          plan.algorithmVersion || MEMORY_ALGORITHM_VERSION,
          normalizedBackupDateTime(plan.createdAt) ?? restoreFallbackDateTime,
          normalizedBackupDateTime(plan.updatedAt) ?? restoreFallbackDateTime,
        ],
      )
      planKeyToId.set(`${plan.backupId ?? ''}`.trim(), Number(planResult.insertId))
    }
    for (const review of memoryReviews) {
      const planId = planKeyToId.get(`${review.planBackupId ?? ''}`.trim())
      const historyId = historyKeyToId.get(`${review.historyBackupId ?? ''}`.trim())
      if (!planId || !historyId) continue
      const [reviewResult] = await conn.execute(
        `INSERT INTO memory_reviews
          (plan_id, history_id, stage, interval_minutes, interval_label, due_at, status,
           reviewed_at, postponed_until, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          planId,
          historyId,
          Number(review.stage) || 1,
          Number(review.intervalMinutes) || 10,
          review.intervalLabel || memoryIntervalLabel(Number(review.intervalMinutes) || 10),
          normalizedBackupDateTime(review.dueAt) ?? restoreFallbackDateTime,
          allowedValue(review.status, ['pending', 'postponed', 'reviewed', 'skipped', 'superseded'], 'pending'),
          normalizedBackupDateTime(review.reviewedAt),
          normalizedBackupDateTime(review.postponedUntil),
          normalizedBackupDateTime(review.createdAt) ?? normalizedBackupDateTime(review.dueAt) ?? restoreFallbackDateTime,
          normalizedBackupDateTime(review.updatedAt) ?? normalizedBackupDateTime(review.dueAt) ?? restoreFallbackDateTime,
        ],
      )
      reviewKeyToId.set(`${review.backupId ?? ''}`.trim(), Number(reviewResult.insertId))
    }
    for (const log of memoryReviewLogs) {
      const planId = planKeyToId.get(`${log.planBackupId ?? ''}`.trim())
      const historyId = historyKeyToId.get(`${log.historyBackupId ?? ''}`.trim())
      if (!planId || !historyId || !log.requestId) continue
      await conn.execute(
        `INSERT INTO memory_review_logs
          (request_id, plan_id, review_id, next_review_id, history_id, rating, elapsed_days,
           previous_state, previous_difficulty, previous_stability_days, previous_review_count,
           previous_lapse_count, previous_due_at, next_state, next_difficulty,
           next_stability_days, next_due_at, undone, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          log.requestId,
          planId,
          log.reviewBackupId
            ? reviewKeyToId.get(`${log.reviewBackupId}`.trim()) ?? null
            : null,
          log.nextReviewBackupId
            ? reviewKeyToId.get(`${log.nextReviewBackupId}`.trim()) ?? null
            : null,
          historyId,
          allowedValue(log.rating, ['again', 'hard', 'good', 'easy'], 'again'),
          Number(log.elapsedDays) || 0,
          allowedValue(log.previousState, ['learning', 'relearning', 'review'], 'learning'),
          Number(log.previousDifficulty) || 5,
          Number(log.previousStabilityDays) || 1,
          Number(log.previousReviewCount) || 0,
          Number(log.previousLapseCount) || 0,
          normalizedBackupDateTime(log.previousDueAt),
          allowedValue(log.nextState, ['learning', 'relearning', 'review'], 'learning'),
          Number(log.nextDifficulty) || 5,
          Number(log.nextStabilityDays) || 1,
          normalizedBackupDateTime(log.nextDueAt) ?? restoreFallbackDateTime,
          log.undone ? 1 : 0,
          normalizedBackupDateTime(log.reviewedAt) ?? restoreFallbackDateTime,
        ],
      )
    }
    if (!memoryPlans.length && Number(backup.version ?? 1) < 3 && restoredSettings.memoryEnabled) {
      await backfillMemoryPlans(conn)
    }

    const learningSessionKeyToId = new Map()
    const learningSessions = Array.isArray(backup.learningSessions) ? backup.learningSessions : []
    const restoredLearningSessions = []
    const restoreLearningSourceId = (sourceType, sourceBackupId) => {
      if (!sourceBackupId) return null
      if (sourceType === 'material' || sourceType === 'reading') {
        return itemKeyToId.get(`${sourceBackupId}`.trim()) ?? null
      }
      if (sourceType === 'history' || sourceType === 'memory') {
        return historyKeyToId.get(`${sourceBackupId}`.trim()) ?? null
      }
      return null
    }
    for (const session of learningSessions.slice(0, 100_000)) {
      const sourceType = `${session.sourceType ?? 'manual'}`
      const [result] = await conn.execute(
        `INSERT INTO learning_sessions
          (method_id, method_version, source_type, source_id, source_title, goal,
           duration_minutes, status, current_step, steps_json, started_at, completed_at,
           next_review_at, review_interval_days, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `${session.methodId ?? 'active-recall'}`.slice(0, 80),
          Math.max(1, Number(session.methodVersion) || 1),
          sourceType,
          restoreLearningSourceId(sourceType, session.sourceBackupId),
          `${session.sourceTitle ?? '未命名学习内容'}`.slice(0, 240),
          `${session.goal ?? 'understand'}`.slice(0, 20),
          Math.max(1, Number(session.durationMinutes) || 15),
          ['active', 'completed', 'abandoned'].includes(session.status) ? session.status : 'completed',
          Math.max(0, Number(session.currentStep) || 0),
          JSON.stringify(Array.isArray(session.steps) ? session.steps : []),
          normalizedBackupDateTime(session.startedAt),
          normalizedBackupDateTime(session.completedAt),
          normalizedBackupDateTime(session.nextReviewAt),
          session.reviewIntervalDays === null ? null : Math.max(1, Number(session.reviewIntervalDays) || 1),
          normalizedBackupDateTime(session.createdAt)
            ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
          normalizedBackupDateTime(session.updatedAt)
            ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
        ],
      )
      const sessionId = Number(result.insertId)
      const backupId = `${session.backupId ?? ''}`.trim()
      if (backupId) learningSessionKeyToId.set(backupId, sessionId)
      restoredLearningSessions.push({ session, sessionId })
    }
    for (const restored of restoredLearningSessions) {
      const reviewedById = learningSessionKeyToId.get(`${restored.session.reviewedBySessionBackupId ?? ''}`.trim())
      if (reviewedById) {
        await conn.execute('UPDATE learning_sessions SET reviewed_by_session_id = ? WHERE id = ?', [
          reviewedById,
          restored.sessionId,
        ])
      }
    }
    for (const attempt of (Array.isArray(backup.learningAttempts) ? backup.learningAttempts : []).slice(0, 500_000)) {
      const sessionId = learningSessionKeyToId.get(`${attempt.sessionBackupId ?? ''}`.trim())
      if (!sessionId) continue
      const objectType = `${attempt.objectType ?? 'manual'}`
      await conn.execute(
        `INSERT INTO learning_attempts
          (session_id, step_key, action_type, object_type, object_id, response_text,
           score, confidence, used_hint, error_type, duration_ms, feedback_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          sessionId,
          `${attempt.stepKey ?? 'step'}`.slice(0, 64),
          `${attempt.actionType ?? 'reflect'}`.slice(0, 20),
          objectType,
          restoreLearningSourceId(objectType, attempt.objectBackupId),
          `${attempt.response ?? ''}`.slice(0, 50_000),
          attempt.score === null ? null : Math.max(0, Math.min(1, Number(attempt.score) || 0)),
          attempt.confidence === null ? null : Math.max(0, Math.min(4, Number(attempt.confidence) || 0)),
          attempt.usedHint ? 1 : 0,
          `${attempt.errorType ?? ''}`.slice(0, 32) || null,
          Math.max(0, Number(attempt.durationMs) || 0),
          JSON.stringify(attempt.feedback && typeof attempt.feedback === 'object' ? attempt.feedback : {}),
          normalizedBackupDateTime(attempt.createdAt)
            ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
        ],
      )
    }

    const preferences = backup.feedbackPreferences && typeof backup.feedbackPreferences === 'object'
      ? backup.feedbackPreferences
      : {}
    const feedbackRetentionDays = [0, 30, 90, 180, 365, 1095].includes(Number(preferences.retentionDays))
      ? Number(preferences.retentionDays) : 0
    const feedbackRetentionCutoff = feedbackRetentionDays > 0
      ? Date.now() - feedbackRetentionDays * 24 * 60 * 60 * 1_000 : Number.NEGATIVE_INFINITY
    const feedbackRestoredAt = new Date().toISOString().slice(0, 23).replace('T', ' ')
    await conn.execute(
      `INSERT INTO feedback_preferences
        (id, enabled, prompt_after_generation, capture_system_notices, coach_enabled, coaching_mode,
         training_reminders, quiet_hours_start, quiet_hours_end, sensitive_mode, retention_days, events_cleared_at,
         adaptive_interventions_enabled, fade_out_enabled, research_mode_enabled, allow_experimental_interventions, research_design)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        preferences.enabled === false ? 0 : 1,
        preferences.promptAfterGeneration === false ? 0 : 1,
        preferences.captureSystemNotices === false ? 0 : 1,
        preferences.coachEnabled === false ? 0 : 1,
        ['active', 'balanced', 'gentle'].includes(preferences.coachingMode)
          ? preferences.coachingMode
          : 'balanced',
        preferences.trainingReminders ? 1 : 0,
        Number.isInteger(Number(preferences.quietHoursStart))
          ? Math.max(0, Math.min(23, Number(preferences.quietHoursStart)))
          : 22,
        Number.isInteger(Number(preferences.quietHoursEnd))
          ? Math.max(0, Math.min(23, Number(preferences.quietHoursEnd)))
          : 8,
        preferences.sensitiveMode ? 1 : 0,
        feedbackRetentionDays,
        feedbackRestoredAt,
        preferences.adaptiveInterventionsEnabled === false ? 0 : 1,
        preferences.fadeOutEnabled === false ? 0 : 1,
        preferences.researchModeEnabled ? 1 : 0,
        preferences.allowExperimentalInterventions ? 1 : 0,
        ['aa', 'micro-randomized', 'off', 'shadow'].includes(preferences.researchDesign) ? preferences.researchDesign : 'off',
      ],
    )
    for (const event of (Array.isArray(backup.feedbackEvents) ? backup.feedbackEvents : [])) {
      const meta = event.meta && typeof event.meta === 'object' && !Array.isArray(event.meta)
        ? { ...event.meta }
        : {}
      if (meta.historyBackupId) {
        meta.historyId = historyKeyToId.get(`${meta.historyBackupId}`.trim()) ?? null
        delete meta.historyBackupId
      }
      const createdAt = normalizedBackupDateTime(event.createdAt)
      if (!event.id || !createdAt) continue
      if (meta.deleted !== true && Date.parse(`${createdAt.replace(' ', 'T')}Z`) <= feedbackRetentionCutoff) continue
      await conn.execute(
        `INSERT INTO feedback_events
          (event_uid, context, phase, source, loop_uid, label, value, reason, note, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE event_uid = VALUES(event_uid)`,
        [
          `${event.id}`.slice(0, 120),
          `${event.context ?? 'system'}`.slice(0, 20),
          `${event.phase ?? 'outcome'}`.slice(0, 20),
          `${event.source ?? 'explicit'}`.slice(0, 20),
          `${event.loopId ?? ''}`.slice(0, 120) || null,
          `${event.label ?? '反馈事件'}`.slice(0, 240),
          `${event.value ?? ''}`.slice(0, 120),
          `${event.reason ?? ''}`.slice(0, 120) || null,
          `${event.note ?? ''}`.slice(0, 500) || null,
          JSON.stringify(meta),
          createdAt,
        ],
      )
    }

    await rebuildTagIndex(conn)
    await options.afterRestore?.({ backup, defaultGroupId: restoredSettings.defaultGroupId })
    await conn.commit()
    committed = true
    clearMediaRuntimeCaches()
    // 仅删除恢复后不再被数据库引用的旧文件，避免共享素材路径被误删。
    await removeUnreferencedMaterialFiles(conn, oldFilePaths).catch((error) => {
      // 数据库恢复已经提交，清理失败只保留冗余文件，不能把成功恢复误报为失败。
      console.warn(`[backup] 无法清理恢复前的未引用素材：${errorMessage(error)}`)
    })
    return restoredSettings.defaultGroupId
  } catch (error) {
    if (!committed) {
      const rolledBack = await conn.rollback().then(() => true, () => false)
      if (rolledBack) await removeMaterialFiles(writtenPaths)
    }
    throw error
  }
}



export function createServerCommandContext() {
  return {
  DEFAULT_SETTINGS,
  MAX_COMPLEX_MATERIAL_ITEMS,
  MAX_GENERATION_COUNT,
  MAX_IMAGES_PER_MATERIAL,
  MAX_IMAGE_UPLOADS_PER_REQUEST,
  MAX_MYSQL_UNSIGNED_INT,
  MEMORY_ALGORITHM_VERSION,
  get accessConfig() {
    return getAccessConfig()
  },
  accessReadOnly,
  actorLabel,
  assertCommandWritable,
  adaptiveMemoryOutcome,
  appData,
  appResources,
  assertAccessNotLocked,
  assetStoredPaths,
  backfillMemoryPlans,
  backgroundAssetFromRow,
  backgroundAssetSummary,
  backgroundOrderBy,
  backgroundWhereClause,
  boundedPositiveInteger,
  cleanupExpiredImportStaging,
  clearAccessFailures,
  clearMediaRuntimeCaches,
  clearRandomStatsRows,
  createBackupData,
  createBackupZip,
  createBackupZipFile,
  createDiagnosticBundle,
  createHistoryMediaSnapshot,
  createMemoryPlanForHistory,
  decodeImageUpload,
  inspectImageFile,
  ensureDatabase,
  errorMessage,
  extractTags,
  generateRandomSelection,
  getWebPushPublicConfig,
  groupExists,
  historyLikePattern,
  historyWhereClause,
  importItemFromRow,
  importSessionFromRow,
  importSourceTags,
  importStagingRelativePath,
  importStorageStatus,
  importTextPreview,
  incrementMemoryCounter,
  insertMaterialAssetsFromImages,
  insertMaterialAssetsFromImageIterable,
  issueAccessToken,
  issueFeedbackWatchAccessToken,
  itemGroupId,
  jsonText,
  loadHistory,
  loadHistoryPage,
  loadHistorySnapshots,
  loadImportAssets,
  loadImportSession,
  loadAccessAudit,
  loadDataDiagnostics,
  loadItems,
  loadItemsByIds,
  loadItemsForGroups,
  loadMaterialItem,
  loadMaterialPage,
  loadMaterialSnapshots,
  loadOperationJournal,
  loadQuoteSnapshots,
  loadRandomItemStats,
  loadRandomStatsRows,
  loadRecycleBin,
  opsStatus,
  loadSettings,
  loadMemoryCardCandidates,
  mapMemoryReview,
  materialAssetInsertValues,
  materialItemType,
  materialRandomCandidates,
  materialTitle,
  materialTitleFromNames,
  materialValue,
  mediaAssetFromRow,
  memoryRatingLabel,
  memoryReviewSelectSql,
  mergeStoredPassword,
  mergedTagsJson,
  mkdir,
  nonEmptyName,
  normalizeBackgroundMotionPreset,
  normalizeBackgroundPalette,
  normalizeDesiredRetention,
  normalizeMemoryAlgorithmMode,
  normalizeGroupDisplayConfig,
  normalizeHistoryQuery,
  normalizeImportCleanupStatuses,
  normalizeImportItemStatus,
  normalizeImportItemType,
  normalizeImportSourceType,
  normalizeImportStatus,
  normalizeMemoryCounter,
  normalizeMemoryDifficulty,
  normalizeMemoryElapsedDays,
  normalizeMemoryRating,
  normalizeMemoryStabilityDays,
  normalizeMemoryStatus,
  syncMemoryCardsForHistory,
  normalizeRandomPreviousPayload,
  normalizeRandomRulePayload,
  normalizeSessionKey,
  normalizeTags,
  normalizedWeight,
  numberOrZero,
  optionalLabel,
  optionalTitle,
  pagedResult,
  parseJsonObject,
  parseLines,
  path,
  quoteGroupExists,
  quoteGroupId,
  readFile,
  recordAccessFailure,
  registerWebPushSubscription,
  removeImportSessionStaging,
  removeImportStagingFiles,
  removeMaterialFiles,
  removeUnreferencedMaterialFiles,
  requestAccessToken,
  requestAccessCanWrite,
  rebuildTagIndex,
  resolveImportStagingPath,
  revokeAccessSessions,
  signedFeedbackWatchSession,
  saveAccessMode,
  restoreBackupData, restoreBackupZip, restoreBackupZipFile,
  restoreRecycleEntry,
  runMediaConsistencyCheck,
  saveBackgroundAsset,
  saveMaterialAsset,
  saveQuoteSpotlightPreference,
  saveSettingsToDb,
  sha256,
  softDeleteRows,
  sourceDeviceLabel,
  stat,
  stagedAssetToMaterialImage,
  writeImportStagingFile,
  writeImportStagingFileFromPath,
  syncItemTags,
  syncItemTagsBatch,
  syncMaterialGroupTags,
  syncQuoteGroupTags,
  syncRandomItemStats,
  testMysqlConnection,
  undoOperation,
  unregisterWebPushSubscription,
  updateAutomationTask,
  uniquePositiveIds,
  verifyAccessPassword,
  verifyAccessToken,
  withAssetSourceMeta,
  withConfiguredConn,
  withConfiguredReadConn,
  writeBackupStatus,
  writeDataVersion,
  writeDbConfig,
  writeFile,
  writeImportAudit,
  writeOperationJournal,
  writeRestoreOperationJournal,
}
}

export {
  HASHED_ASSET_PATH_PATTERN,
  HOST,
  MAX_JSON_BODY_BYTES,
  MAX_ZIP_RESTORE_BYTES,
  PORT,
  PUBLIC_COMMANDS,
  SECURITY_HEADERS,
  accessReadOnly,
  assertCommandWritable,
  actorLabel,
  appData,
  appResources,
  cleanupExpiredImportStaging,
  createBackupZip,
  createBackupZipFile,
  distDir,
  errorMessage,
  logAccess,
  logAudit,
  logError,
  mimeTypes,
  notifyOpsAlerts,
  opsStatus,
  publicHealthStatus,
  repairMissingImportMaterialAssetsOnce,
  requestAccessToken,
  requestAccessCanWrite,
  requestId,
  requestIpAllowed,
  requestOriginAllowed,
  responseCorsOrigin,
  sourceDeviceLabel,
  restoreBackupZip, runImportQueueOnce,
  restoreBackupZipFile,
  setAccessCookie,
  verifyAccessToken,
  withConfiguredConn,
  writeBackupStatus,
  writeRestoreOperationJournal,
}
