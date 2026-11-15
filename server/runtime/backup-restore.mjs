import { validateMaterialGroupBackupHierarchy } from './material-hierarchy-backup.mjs'
import { restoreBackupMaterialTimestamps } from './backup-material-timestamps.mjs'
import { resetClipboardDataset } from './clipboard-schema.mjs'
import { errorMessage } from '../utils/errors.mjs'
import { saveSettingsToDb } from '../db/settings.mjs'
import { resetMaterialRelationBackupData } from './material-relation-backup.mjs'
import {
  removeMaterialFiles,
  removeUnreferencedMaterialFiles,
} from '../media/assets.mjs'
import { clearMediaRuntimeCaches } from '../media/cache.mjs'
import { rebuildTagIndex } from './tags.mjs'
import { restoreBackupMaterials } from './backup-restore-materials.mjs'
import { restoreBackupSettings } from './backup-restore-settings.mjs'
import { restoreBackupHistory } from './backup-restore-history.mjs'
import { restoreBackupLearningAndFeedback } from './backup-restore-learning-feedback.mjs'
import { restoreBackupWorkflowInstances } from './backup-restore-workflows.mjs'
import { restoreBackupTimers } from './backup-timers.mjs'
import { restoreBackupActionCounters } from './backup-action-counters.mjs'
import { prepareBackupPersonalKnowledge, restoreBackupPersonalKnowledge } from './backup-personal-knowledge.mjs'
import { prepareReliableRandomRestore, restoreBackupReliableRandom } from './reliable-random-backup.mjs'
import { prepareCompetitionRestore, restoreBackupCompetitionRuns } from './competition-backup.mjs'
import { prepareCompetitionCohorts, restoreBackupCompetitionCohorts } from './competition-cohort-backup.mjs'
import { restoreBackupLocalAutomation } from './backup-local-automation.mjs'
import { prepareBackupRestoreAssets } from './backup-restore-assets.mjs'
import { remapRestoredQuoteSpotlightSettings } from './quote-spotlight-backup.mjs'
import { loadBackupLibraryFileRows, prepareLibraryFileRestore, preservedLibraryFileRows, restoreLibraryFileRows, removeLibraryFilePaths, removeUnreferencedLibraryFilePaths } from './library-file-backup.mjs'

export async function restoreBackupData(conn, backup, options = {}) {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup) || !Array.isArray(backup.groups)) {
    throw new Error('备份文件格式不正确')
  }
  const collectionFields = [
    'actionCounters', 'backgroundAssets', 'categories', 'feedbackEvents', 'groups', 'history', 'learningAttempts',
    'learningSessions', 'memoryCards', 'memoryPlans', 'memoryReviewLogs', 'memoryReviews', 'presets',
    'workflowInstances',
    'quoteGroups', 'smartViews', 'timerSessions', 'configTemplates', 'autoTagRules', 'tags',
  ]
  for (const field of collectionFields) {
    if (backup[field] !== undefined && !Array.isArray(backup[field])) {
      throw new Error(`备份字段 ${field} 格式不正确`)
    }
  }
  if (backup.materialHierarchyVersion != null && ![1, 2].includes(backup.materialHierarchyVersion)) throw new Error('备份素材库层级版本不受支持，请更新应用')
  validateMaterialGroupBackupHierarchy(backup.groups)
  for (const group of Array.isArray(backup.quoteGroups) ? backup.quoteGroups : []) {
    if (!group || typeof group !== 'object' || Array.isArray(group) || (group.items !== undefined && !Array.isArray(group.items))) {
      throw new Error('备份语录库结构不正确')
    }
  }
  const preparedReliableRandom = prepareReliableRandomRestore(backup)
  const preparedPersonalKnowledge = prepareBackupPersonalKnowledge(backup)
  const preparedCompetitionRuns = prepareCompetitionRestore(backup)
  const preparedCompetitionCohorts = prepareCompetitionCohorts(backup, preparedCompetitionRuns)
  const restoreFallbackDateTime = new Date().toISOString().slice(0, 19).replace('T', ' ')
  const writtenPaths = []
  const requireBackupAssetBuffer = await prepareBackupRestoreAssets(backup, options)
  const oldLibraryRows = await loadBackupLibraryFileRows(conn)
  // 旧版或不含原件的备份不拥有文件域：保留全部旧文件和软删除状态，再按库名重建外键。
  const oldLibraryPaths = [...oldLibraryRows.files.flatMap((file) => [file.file_path, file.preview_path]),
    ...oldLibraryRows.resources.map((resource) => resource.file_path)].filter(Boolean)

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
  const preparedLibraryFiles = await prepareLibraryFileRestore(backup, options)
  const libraryFilesToRestore = preparedLibraryFiles ?? preservedLibraryFileRows(oldLibraryRows)
  let committed = false
  try { await conn.beginTransaction() } catch (error) {
    await removeLibraryFilePaths(preparedLibraryFiles?.writtenPaths ?? [])
    throw error
  }
  try {
    await resetClipboardDataset(conn)
    await conn.query('DELETE FROM library_file_resources')
    await conn.query('DELETE FROM library_files')
    await conn.query('DELETE FROM item_tags')
    // 完整恢复不得混入目标库的旧模板、规则或标签样式；旧版备份缺失字段时恢复为空。
    await conn.query('DELETE FROM tags')
    await conn.query('DELETE FROM config_templates')
    await conn.query('DELETE FROM auto_tag_rules')
    await resetMaterialRelationBackupData(conn)
    // 工作流允许无关联库，完整恢复不能只靠素材库外键级联清理旧实例。
    await conn.query('DELETE FROM workflow_instances')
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
    await restoreLibraryFileRows(conn, libraryFilesToRestore, groupNameToId)
    const { restoredSettings, smartViewKeyToId } = await restoreBackupSettings(conn, backup, {
      categoryKeyToId,
      groupNameToId,
      itemKeyToId,
      requireBackupAssetBuffer,
      writtenPaths,
    })
    const restoredHistory = await restoreBackupHistory(conn, backup, {
      categoryKeyToId,
      groupNameToId,
      smartViewKeyToId,
      itemKeyToId,
      requireBackupAssetBuffer,
      restoreFallbackDateTime,
      restoredSettings,
      writtenPaths,
    })
    Object.assign(restoredSettings, remapRestoredQuoteSpotlightSettings(restoredSettings, backup.settings, restoredHistory))
    await saveSettingsToDb(conn, restoredSettings)
    await restoreBackupLearningAndFeedback(conn, backup, {
      historyKeyToId: restoredHistory.historyKeyToId,
      itemKeyToId,
      memoryCardKeyToId: restoredHistory.cardKeyToId,
    })
    await restoreBackupWorkflowInstances(conn, backup, {
      groupKeyToId: groupNameToId,
      itemKeyToId, categoryKeyToId, smartViewKeyToId,
    })
    await restoreBackupTimers(conn, backup)
    await restoreBackupActionCounters(conn, backup)
    await restoreBackupPersonalKnowledge(conn, preparedPersonalKnowledge)
    await conn.query('DELETE FROM competition_cohorts')
    await restoreBackupCompetitionRuns(conn, preparedCompetitionRuns)
    await restoreBackupCompetitionCohorts(conn, preparedCompetitionCohorts)
    await restoreBackupReliableRandom(conn, preparedReliableRandom)
    // 恢复会连同设备与配对一起清空：旧库遗留的代理令牌不得在换库后继续可用。
    await restoreBackupLocalAutomation(conn, backup)

    await rebuildTagIndex(conn)
    await restoreBackupMaterialTimestamps(conn, backup, { categoryKeyToId, groupNameToId, itemKeyToId })
    await options.afterRestore?.({ backup, defaultGroupId: restoredSettings.defaultGroupId })
    await conn.commit()
    committed = true
    clearMediaRuntimeCaches()
    // 仅删除恢复后不再被数据库引用的旧文件，避免共享素材路径被误删。
    await removeUnreferencedMaterialFiles(conn, oldFilePaths).catch((error) => {
      // 数据库恢复已经提交，清理失败只保留冗余文件，不能把成功恢复误报为失败。
      console.warn(`[backup] 无法清理恢复前的未引用素材：${errorMessage(error)}`)
    })
    await removeUnreferencedLibraryFilePaths(conn, oldLibraryPaths).catch((error) => {
      console.warn(`[backup] 无法清理恢复前的文件原件：${errorMessage(error)}`)
    })
    return restoredSettings.defaultGroupId
  } catch (error) {
    if (!committed) {
      const rolledBack = await conn.rollback().then(() => true, () => false)
      if (rolledBack) {
        await removeMaterialFiles(writtenPaths)
        await removeLibraryFilePaths(preparedLibraryFiles?.writtenPaths ?? [])
      }
    }
    throw error
  }
}
