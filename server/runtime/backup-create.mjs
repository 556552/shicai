import { loadBackupUserConfig } from './backup-user-config.mjs'
import { loadSettings } from '../db/settings.mjs'
import {
  createBackupAssetWriter,
  loadBackupMaterialRows,
  populateBackupMaterials,
  prepareBackupMaterials,
} from './backup-create-materials.mjs'
import {
  createBackupBackgroundAssets,
  createBackupSettings,
  loadBackupBackgroundRows,
  loadBackupSettingsRows,
} from './backup-create-settings.mjs'
import {
  createBackupHistoryQuoteMemory,
  loadBackupHistoryRows,
  loadBackupQuoteMemoryRows,
} from './backup-create-history.mjs'
import {
  createBackupLearningAndFeedback,
  loadBackupLearningFeedbackRows,
} from './backup-create-learning-feedback.mjs'
import {
  createBackupWorkflowInstances,
  loadBackupWorkflowRows,
} from './backup-create-workflows.mjs'
import { loadBackupTimers } from './backup-timers.mjs'
import { loadBackupActionCounters } from './backup-action-counters.mjs'
import { loadBackupCompetitionData } from './competition-cohort-backup.mjs'
import { loadBackupLocalAutomationRecipes } from './backup-local-automation.mjs'
import { assertBackupSourceBudget } from './backup-budget.mjs'
import { withConsistentBackupSnapshot } from './backup-snapshot.mjs'
import { createBackupJsonAssetBudget } from './backup-stream.mjs'
import { MAX_BACKUP_ASSET_BYTES, MAX_JSON_BODY_BYTES } from './config.mjs'
import { loadBackupLibraryFileRows, populateBackupLibraryFiles, withLibraryFileBackupLease } from './library-file-backup.mjs'

export const createBackupData = (conn, options = {}) => withLibraryFileBackupLease(conn,
  () => withConsistentBackupSnapshot(conn, (releaseSnapshot) => collectBackupData(conn, { ...options, releaseSnapshot })))

async function collectBackupData(conn, options = {}) {
  const assetMode = options.assetMode ?? 'base64'
  const zipFiles = options.zipFiles
  await assertBackupSourceBudget(conn, assetMode)
  const settings = await loadSettings(conn)
  // 数据库读取顺序是备份一致性契约的一部分，各领域 loader 必须按此顺序执行。
  const materialRows = await loadBackupMaterialRows(conn, assetMode)
  const libraryFileRows = assetMode === 'omit' ? { files: [], resources: [], groups: [] } : await loadBackupLibraryFileRows(conn)
  const historyRows = await loadBackupHistoryRows(conn)
  const backgroundRows = await loadBackupBackgroundRows(conn)
  const quoteMemoryRows = await loadBackupQuoteMemoryRows(conn)
  const learningFeedbackRows = await loadBackupLearningFeedbackRows(conn)
  const workflowRows = await loadBackupWorkflowRows(conn)
  const settingsRows = await loadBackupSettingsRows(conn)
  const timerRows = await loadBackupTimers(conn)
  const actionCounters = await loadBackupActionCounters(conn)
  const competition = await loadBackupCompetitionData(conn)
  // 只备份启用中的配方定义；设备、配对、计划与任务属于本机运行态，其中还含代理令牌与配对码摘要，不出库。
  const localAutomationRecipes = await loadBackupLocalAutomationRecipes(conn)
  const preparedMaterials = await prepareBackupMaterials(conn, materialRows, { assetMode, settings, zipFiles })

  const userConfig = await loadBackupUserConfig(conn, preparedMaterials, settingsRows.smartViewRows)

  // 中文注释：所有数据库行已装入内存后立即释放一致性快照，媒体文件 I/O 不再长期占用事务和 undo 历史。
  await options.releaseSnapshot?.()
  const warnings = []
  const reserveJsonAssetBytes = createBackupJsonAssetBudget(assetMode)
  const assetWriter = createBackupAssetWriter({ assetMode, zipFiles, warnings, reserveJsonAssetBytes })
  // 媒体读取顺序保持背景、素材、历史、记忆不变，确保告警与 ZIP 清单稳定。
  const backgroundAssets = await createBackupBackgroundAssets(backgroundRows, assetWriter.backupAsset)
  const materials = await populateBackupMaterials(preparedMaterials, assetWriter.backupAsset)
  const libraryFiles = await populateBackupLibraryFiles(libraryFileRows, { assetMode, zipFiles, reserveJsonAssetBytes })
  const historyMemory = await createBackupHistoryQuoteMemory(historyRows, quoteMemoryRows, {
    assetMode,
    backupAsset: assetWriter.backupAsset,
    itemIdToBackupId: materials.itemIdToBackupId,
    warnings,
  })
  const backupSettings = createBackupSettings(settings, settingsRows, {
    ...materials,
    quoteGroupIdToBackupId: historyMemory.quoteGroupIdToBackupId,
    quoteItemIdToBackupId: historyMemory.quoteItemIdToBackupId,
  })
  const learningFeedback = createBackupLearningAndFeedback(learningFeedbackRows, {
    historyIdToBackupId: historyMemory.historyIdToBackupId,
    itemIdToBackupId: materials.itemIdToBackupId,
    memoryCardIdToBackupId: historyMemory.cardIdToBackupId,
  })
  if (assetWriter.getAssetBytes() > MAX_BACKUP_ASSET_BYTES) throw new Error('备份媒体超过二进制容量限制')
  if (assetMode === 'base64' && assetWriter.getAssetBytes() + (libraryFiles.assetBytes ?? 0) > Math.floor(MAX_JSON_BODY_BYTES / 2)) throw Object.assign(new Error('JSON 备份原件与媒体超过容量，请使用 ZIP 备份'), { code: 'BACKUP_JSON_ASSET_BUDGET_EXCEEDED' })
  const backup = {
    version: assetMode === 'path' ? 14 : 12,
    exportedAt: new Date().toISOString(), includesMedia: assetMode !== 'omit',
    assetBytes: assetWriter.getAssetBytes() + (libraryFiles.assetBytes ?? 0), libraryFiles, warnings, defaultGroupName: materials.defaultGroupName,
    settings: backupSettings.settings, categories: materials.categories, groups: materials.groups,
    quoteGroups: historyMemory.quoteGroups, backgroundAssets, presets: backupSettings.presets,
    smartViews: backupSettings.smartViews, history: historyMemory.history,
    memoryCards: historyMemory.memoryCards, memoryPlans: historyMemory.memoryPlans,
    memoryReviews: historyMemory.memoryReviews, memoryReviewLogs: historyMemory.memoryReviewLogs,
    workflowInstances: createBackupWorkflowInstances(workflowRows, {
      groupIdToBackupId: materials.groupBackupIdById,
      itemIdToBackupId: materials.itemIdToBackupId,
    }),
    ...learningFeedback, materialRelationTypes: materials.materialRelationTypes,
    materialRelations: materials.materialRelations, actionCounters, ...userConfig,
    localAutomationRecipes, ...competition, ...timerRows,
    ...(options.label ? { label: options.label } : {}),
  }
  // 按恢复端实际载荷计算：正文、转义、媒体与标签必须共享同一 HTTP 容量预算。
  if (assetMode === 'base64' && Buffer.byteLength(JSON.stringify({ backup })) > MAX_JSON_BODY_BYTES) {
    throw Object.assign(new Error('JSON 完整备份超过恢复容量，请使用 ZIP 备份'), { code: 'BACKUP_JSON_BODY_BUDGET_EXCEEDED' })
  }
  return backup
}
