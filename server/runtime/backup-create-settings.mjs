import { parseJsonObject, parseJsonStringArray } from '../utils/json.mjs'
import { normalizeBackgroundMotionPreset, normalizeBackgroundPalette } from '../media/backgrounds.mjs'
import { loadPresets } from './app-data.mjs'
import { backupGenerationRuleSnapshot, backupGenerationSourceScope } from './generation-source-backup.mjs'
import { normalizeSmartViewRule } from './smart-views.mjs'

export async function loadBackupBackgroundRows(conn) {
  const [backgroundAssetRows] = await conn.query(`
    SELECT id, title, file_name, file_path, mime_type, file_size, content_hash, palette_json,
      thumbnail_path, thumbnail_mime_type, thumbnail_size,
      tags_json, weight, enabled, motion_preset, created_at, updated_at
    FROM background_assets
    WHERE deleted_at IS NULL
    ORDER BY id ASC
  `)
  return backgroundAssetRows
}

export async function loadBackupSettingsRows(conn) {
  const presets = await loadPresets(conn)
  const [smartViewRows] = await conn.query(
    'SELECT id, name, description, rule_json, created_at, updated_at FROM smart_views ORDER BY id ASC',
  )
  return { presets, smartViewRows }
}

export async function createBackupBackgroundAssets(backgroundAssetRows, backupAsset) {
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
  return backgroundAssets
}

export function createBackupSettings(settings, rows, {
  categoryBackupIdById,
  groupBackupIdById,
  itemIdToBackupId = new Map(),
  quoteGroupIdToBackupId = new Map(),
  quoteItemIdToBackupId = new Map(),
}) {
  const smartViewBackupIdById = new Map(
    rows.smartViewRows.map((view) => [Number(view.id), `smart-view-${view.id}`]),
  )
  const backupSettings = {
    ...settings,
    quoteSpotlightGroupBackupId: quoteGroupIdToBackupId.get(Number(settings.quoteSpotlightGroupId)) ?? null,
    quoteSpotlightFixedQuoteBackupId: quoteItemIdToBackupId.get(Number(settings.quoteSpotlightFixedQuoteId)) ?? null,
    generationSourceScope: backupGenerationSourceScope(
      settings.generationSourceScope,
      categoryBackupIdById,
      groupBackupIdById,
      smartViewBackupIdById,
      itemIdToBackupId,
    ),
  }
  const presets = rows.presets.map((preset) => ({
    ...preset,
    ruleSnapshot: backupGenerationRuleSnapshot(preset.ruleSnapshot, { categoryBackupIdById, groupBackupIdById, smartViewBackupIdById, itemIdToBackupId }),
    sourceScope: backupGenerationSourceScope(
      preset.sourceScope,
      categoryBackupIdById,
      groupBackupIdById,
      smartViewBackupIdById,
      itemIdToBackupId,
    ),
  }))
  const smartViews = rows.smartViewRows.map((view) => {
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
  return { settings: backupSettings, presets, smartViews }
}
