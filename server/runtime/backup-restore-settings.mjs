import { restoreBackupUserConfig } from './backup-user-config.mjs'
import { normalizePinnedMaterialCategoryIds } from '../../shared/materialCategoryPins.mjs'
import { DEFAULT_SETTINGS, normalizePinnedMaterialGroupIds, saveSettingsToDb } from '../db/settings.mjs'
import { normalizeMaterialGroupOrderIds } from '../../shared/materialGroupOrdering.mjs'
import { jsonText } from '../utils/json.mjs'
import { uniqueGroupName } from '../utils/names.mjs'
import { normalizedBackupDateTime } from '../utils/validation.mjs'
import { MAX_GENERATION_COUNT } from '../../shared/commandSchemaUtils.mjs'
import { assetStoredPaths, saveBackgroundAsset } from '../media/assets.mjs'
import { normalizeBackgroundMotionPreset, normalizeBackgroundPalette } from '../media/backgrounds.mjs'
import { normalizedWeight, remapRuleSnapshotGroupIds } from './backup-data-helpers.mjs'
import { optionalTitle } from './material-helpers.mjs'
import { restoreGenerationSourceScope } from './generation-source-backup.mjs'
import { normalizeSmartViewRule } from './smart-views.mjs'
import { normalizeTags } from './tags.mjs'

export async function restoreBackupSettings(conn, backup, {
  categoryKeyToId,
  groupNameToId,
  itemKeyToId,
  requireBackupAssetBuffer,
  writtenPaths,
}) {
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

  await restoreBackupUserConfig(conn, backup, { categoryKeyToId, groupNameToId, smartViewKeyToId, itemKeyToId })

  const firstGroupId = [...groupNameToId.values()][0] ?? null
  const restoredSettings = {
    ...DEFAULT_SETTINGS,
    ...backup.settings,
    materialGroupOrderIds: normalizeMaterialGroupOrderIds(backup.settings?.materialGroupOrderIds)
      .map((id) => groupNameToId.get(`group-${id}`)).filter((id) => id !== undefined),
    pinnedMaterialGroupIds: normalizePinnedMaterialGroupIds(backup.settings?.pinnedMaterialGroupIds)
      .map((id) => groupNameToId.get(`group-${id}`)).filter((id) => id !== undefined),
    // 分类重建会改变数据库 ID；仅恢复本次备份中仍存在的置顶引用。
    pinnedMaterialCategoryIds: normalizePinnedMaterialCategoryIds(backup.settings?.pinnedMaterialCategoryIds)
      .map((id) => categoryKeyToId.get(`category-${id}`)).filter((id) => id !== undefined),
    defaultGroupId: groupNameToId.get(backup.defaultGroupBackupId ?? backup.defaultGroupName) ?? firstGroupId,
    generationSourceScope: restoreGenerationSourceScope(
      backup.settings?.generationSourceScope,
      categoryKeyToId,
      groupNameToId,
      smartViewKeyToId,
      itemKeyToId,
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
        (name, count_requested, allow_repeat, output_format, output_template, include_index, source_scope_json, rule_snapshot_json)
      VALUES
        (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        count_requested = VALUES(count_requested),
        allow_repeat = VALUES(allow_repeat),
        output_format = VALUES(output_format),
        output_template = VALUES(output_template),
        include_index = VALUES(include_index),
        source_scope_json = VALUES(source_scope_json),
        rule_snapshot_json = VALUES(rule_snapshot_json)
      `,
      [
        name,
        countRequested,
        preset.allowRepeat ? 1 : 0,
        preset.outputFormat || 'lines',
        preset.outputTemplate || '',
        preset.includeIndex ? 1 : 0,
        preset.sourceScope
          ? JSON.stringify(restoreGenerationSourceScope(preset.sourceScope, categoryKeyToId, groupNameToId, smartViewKeyToId, itemKeyToId))
          : null,
        preset.ruleSnapshot ? JSON.stringify(remapRuleSnapshotGroupIds(preset.ruleSnapshot, groupNameToId, { categoryKeyToId, smartViewKeyToId, itemKeyToId })) : null,
      ],
    )
  }

  const backgroundAssets = Array.isArray(backup.backgroundAssets) ? backup.backgroundAssets : []
  for (const asset of backgroundAssets) {
    const restoredAsset = await requireBackupAssetBuffer(asset)
    const savedAsset = await saveBackgroundAsset(restoredAsset.image)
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
  return { restoredSettings, smartViewKeyToId }
}
