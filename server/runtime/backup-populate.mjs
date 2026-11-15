import { jsonByteLength } from './json-stream.mjs'
import { createBackupAssetWriter, populateBackupMaterials } from './backup-create-materials.mjs'
import { createBackupBackgroundAssets, createBackupSettings } from './backup-create-settings.mjs'
import { createBackupHistoryQuoteMemory } from './backup-create-history.mjs'
import { createBackupLearningAndFeedback } from './backup-create-learning-feedback.mjs'
import { createBackupWorkflowInstances } from './backup-create-workflows.mjs'
import { createBackupJsonAssetBudget } from './backup-stream.mjs'
import { MAX_BACKUP_ASSET_BYTES, MAX_JSON_BODY_BYTES } from './config.mjs'
import { populateBackupLibraryFiles } from './library-file-backup.mjs'

export async function populateBackupData(snapshot, options) {
  const { settings, libraryFileRows, historyRows, backgroundRows, quoteMemoryRows, learningFeedbackRows,
    workflowRows, settingsRows, timerRows, actionCounters, personalKnowledge, competition, reliableRandom, localAutomationRecipes, preparedMaterials, userConfig, archiveEntries } = snapshot
  const { assetMode = 'base64', zipFiles } = options
  for (const entry of archiveEntries) {
    options.signal?.throwIfAborted()
    if (zipFiles.add) await zipFiles.add(...entry)
    else zipFiles.set(...entry)
    entry[1] = null
  }
  const warnings = []
  const reserveJsonAssetBytes = createBackupJsonAssetBudget(assetMode)
  const assetWriter = createBackupAssetWriter({ assetMode, zipFiles, warnings, reserveJsonAssetBytes, signal: options.signal })
  // 媒体读取顺序保持背景、素材、历史、记忆不变，确保告警与 ZIP 清单稳定。
  const backgroundAssets = await createBackupBackgroundAssets(backgroundRows, assetWriter.backupAsset)
  const materials = await populateBackupMaterials(preparedMaterials, assetWriter.backupAsset)
  const libraryFiles = await populateBackupLibraryFiles(libraryFileRows, { assetMode, zipFiles, reserveJsonAssetBytes, signal: options.signal })
  const historyMemory = await createBackupHistoryQuoteMemory(historyRows, quoteMemoryRows, {
    assetMode,
    backupAsset: assetWriter.backupAsset,
    itemIdToBackupId: materials.itemIdToBackupId,
    categoryBackupIdById: materials.categoryBackupIdById,
    groupBackupIdById: materials.groupBackupIdById,
    smartViewBackupIdById: new Map(settingsRows.smartViewRows.map((view) => [Number(view.id), `smart-view-${view.id}`])),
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
  options.signal?.throwIfAborted()
  if (assetWriter.getAssetBytes() > MAX_BACKUP_ASSET_BYTES) throw new Error('备份媒体超过二进制容量限制')
  if (assetMode === 'base64' && assetWriter.getAssetBytes() + (libraryFiles.assetBytes ?? 0) > Math.floor(MAX_JSON_BODY_BYTES / 2)) throw Object.assign(new Error('JSON 备份原件与媒体超过容量，请使用 ZIP 备份'), { code: 'BACKUP_JSON_ASSET_BUDGET_EXCEEDED' })
  const backup = {
    version: assetMode === 'path' ? 14 : 12,
    materialHierarchyVersion: 2,
    exportedAt: new Date().toISOString(), includesMedia: assetMode !== 'omit',
    assetBytes: assetWriter.getAssetBytes() + (libraryFiles.assetBytes ?? 0), libraryFiles, warnings, defaultGroupName: materials.defaultGroupName, defaultGroupBackupId: materials.defaultGroupBackupId,
    settings: backupSettings.settings, categories: materials.categories, groups: materials.groups,
    quoteGroups: historyMemory.quoteGroups, backgroundAssets, presets: backupSettings.presets,
    smartViews: backupSettings.smartViews, history: historyMemory.history,
    memoryCards: historyMemory.memoryCards, memoryPlans: historyMemory.memoryPlans,
    memoryReviews: historyMemory.memoryReviews, memoryReviewLogs: historyMemory.memoryReviewLogs,
    workflowInstances: createBackupWorkflowInstances(workflowRows, {
      groupIdToBackupId: materials.groupBackupIdById,
      itemIdToBackupId: materials.itemIdToBackupId,
      categoryIdToBackupId: materials.categoryBackupIdById,
      smartViewIdToBackupId: new Map(settingsRows.smartViewRows.map((view) => [Number(view.id), `smart-view-${view.id}`])),
    }),
    ...learningFeedback, materialRelationTypes: materials.materialRelationTypes,
    materialRelations: materials.materialRelations, actionCounters, personalKnowledge, ...userConfig,
    localAutomationRecipes, reliableRandom, ...competition, ...timerRows,
    ...(options.label ? { label: options.label } : {}),
  }
  // 保留恢复端完整载荷上界；流式计量包含标签与转义，不在主线程整份stringify。
  if (assetMode === 'base64' && await jsonByteLength({ backup }, { maxBytes: MAX_JSON_BODY_BYTES, signal: options.signal }) > MAX_JSON_BODY_BYTES) {
    throw Object.assign(new Error('JSON 完整备份超过恢复容量，请使用 ZIP 备份'), { code: 'BACKUP_JSON_BODY_BUDGET_EXCEEDED' })
  }
  return backup
}