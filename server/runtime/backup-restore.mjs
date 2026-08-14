import { errorMessage } from '../utils/errors.mjs'
import { resetMaterialRelationBackupData } from './material-relation-backup.mjs'
import {
  decodeBackupImageBuffer,
  removeMaterialFiles,
  removeUnreferencedMaterialFiles,
} from '../media/assets.mjs'
import { clearMediaRuntimeCaches } from '../media/cache.mjs'
import { rebuildTagIndex } from './tags.mjs'
import { restoreBackupMaterials } from './backup-restore-materials.mjs'
import { restoreBackupSettings } from './backup-restore-settings.mjs'
import { restoreBackupHistory } from './backup-restore-history.mjs'
import { restoreBackupLearningAndFeedback } from './backup-restore-learning-feedback.mjs'
import { restoreBackupTimers } from './backup-timers.mjs'
import { restoreBackupActionCounters } from './backup-action-counters.mjs'

export async function restoreBackupData(conn, backup, options = {}) {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup) || !Array.isArray(backup.groups)) {
    throw new Error('备份文件格式不正确')
  }
  const collectionFields = [
    'actionCounters', 'backgroundAssets', 'categories', 'feedbackEvents', 'groups', 'history', 'learningAttempts',
    'learningSessions', 'memoryCards', 'memoryPlans', 'memoryReviewLogs', 'memoryReviews', 'presets',
    'quoteGroups', 'smartViews', 'timerSessions',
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

    const { categoryKeyToId, groupNameToId, itemKeyToId } = await restoreBackupMaterials(conn, backup, {
      readSourceArtifactJson: options.readSourceArtifactJson,
      requireBackupAssetBuffer,
      writtenPaths,
    })
    const restoredSettings = await restoreBackupSettings(conn, backup, {
      categoryKeyToId,
      groupNameToId,
      requireBackupAssetBuffer,
      writtenPaths,
    })
    const historyKeyToId = await restoreBackupHistory(conn, backup, {
      groupNameToId,
      itemKeyToId,
      requireBackupAssetBuffer,
      restoreFallbackDateTime,
      restoredSettings,
      writtenPaths,
    })
    await restoreBackupLearningAndFeedback(conn, backup, { historyKeyToId, itemKeyToId })
    await restoreBackupTimers(conn, backup)
    await restoreBackupActionCounters(conn, backup)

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
