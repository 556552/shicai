import { restoreGenerationSourceScope } from './generation-source-backup.mjs'
import { jsonText, parseJsonObject } from '../utils/json.mjs'
import { normalizedBackupDateTime } from '../utils/validation.mjs'
import { sha256 } from '../media/assets.mjs'

function remapGroupRef(value, groupKeyToId) {
  if (value === null || value === undefined) return value
  const mapped = groupKeyToId.get(`${value}`.trim())
  return mapped === undefined ? (Number.isFinite(Number(value)) ? Number(value) : value) : mapped
}

function remapSettingsSnapshot(snapshot, maps) {
  const { groupKeyToId, itemKeyToId, categoryKeyToId = new Map(), smartViewKeyToId = new Map() } = maps
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return snapshot
  const next = { ...snapshot }
  if (next.defaultGroupId !== undefined) next.defaultGroupId = remapGroupRef(next.defaultGroupId, groupKeyToId)
  const scope = next.generationSourceScope
  if (scope && typeof scope === 'object') {
    const source = scope.kind === 'group' && typeof scope.groupId === 'string'
      ? { ...scope, groupBackupId: scope.groupBackupId ?? scope.groupId } : scope
    next.generationSourceScope = restoreGenerationSourceScope(source, categoryKeyToId, groupKeyToId, smartViewKeyToId, itemKeyToId)
  }
  return next
}

function remapWorkflowSetup(setup, maps) {
  const { itemKeyToId } = maps
  const next = setup && typeof setup === 'object' ? { ...setup } : {}
  const installation = next._installation && typeof next._installation === 'object'
    ? { ...next._installation }
    : null
  if (installation) {
    const settings = installation.settings && typeof installation.settings === 'object'
      ? { ...installation.settings }
      : null
    if (settings) {
      settings.before = remapSettingsSnapshot(settings.before, maps)
      settings.after = remapSettingsSnapshot(settings.after, maps)
      installation.settings = settings
    }
    if (Array.isArray(installation.items)) {
      installation.items = installation.items.map((item) => {
        const backupId = `${item.backupId ?? item.id ?? ''}`.trim()
        const restoredId = itemKeyToId.get(backupId)
        return {
          ...item,
          id: restoredId ?? item.id,
        }
      })
    }
    next._installation = installation
  }
  return next
}

export async function restoreBackupWorkflowInstances(conn, backup, maps) {
  const { groupKeyToId, itemKeyToId } = maps
  const instances = Array.isArray(backup.workflowInstances) ? backup.workflowInstances : []
  for (const instance of instances) {
    const groupId = instance.groupBackupId
      ? groupKeyToId.get(`${instance.groupBackupId}`.trim()) ?? null
      : null
    const installedItemIds = (Array.isArray(instance.installedItemBackupIds) ? instance.installedItemBackupIds : [])
      .map((backupId) => itemKeyToId.get(`${backupId}`.trim()))
      .filter((id) => Number.isFinite(id))
    const setup = remapWorkflowSetup(instance.setup ?? parseJsonObject(instance.setupJson), maps)
    if (groupId && setup._installation) {
      const [groupRows] = await conn.execute(
        `SELECT name, category_id, sort_order, display_config_json, field_schema_json, archived
         FROM material_groups WHERE id = ? LIMIT 1`,
        [groupId],
      )
      if (groupRows[0]) {
        setup._installation.groupFingerprint = sha256(JSON.stringify({
          name: groupRows[0].name,
          categoryId: groupRows[0].category_id === null ? null : Number(groupRows[0].category_id),
          sortOrder: Number(groupRows[0].sort_order ?? 0),
          displayConfigJson: groupRows[0].display_config_json ?? null,
          fieldSchemaJson: groupRows[0].field_schema_json ?? null,
          archived: Number(groupRows[0].archived ?? 0),
        }))
      }
    }
    await conn.execute(
      `INSERT INTO workflow_instances
        (workflow_key, workflow_version, name, status, current_step, group_id, content_mode,
         installed_item_ids_json, setup_json, effective_config_json, definition_snapshot_json,
         install_request_id, completed_at, archived_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `${instance.workflowKey ?? ''}`.slice(0, 80),
        Math.max(1, Number(instance.workflowVersion) || 1),
        `${instance.name ?? '工作流'}`.slice(0, 120),
        `${instance.status ?? 'ready'}`.slice(0, 24),
        `${instance.currentStep ?? 'ready'}`.slice(0, 40),
        groupId,
        `${instance.contentMode ?? 'sample'}`.slice(0, 24),
        jsonText(installedItemIds),
        jsonText(setup),
        jsonText(instance.effectiveConfig ?? {}),
        jsonText(instance.definitionSnapshot ?? {}),
        `${instance.installRequestId ?? instance.backupId ?? ''}`.slice(0, 80),
        normalizedBackupDateTime(instance.completedAt),
        normalizedBackupDateTime(instance.archivedAt),
        normalizedBackupDateTime(instance.createdAt)
          ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
        normalizedBackupDateTime(instance.updatedAt)
          ?? new Date().toISOString().slice(0, 19).replace('T', ' '),
      ],
    )
  }
}
