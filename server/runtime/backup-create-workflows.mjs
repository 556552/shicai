import { groupInstallFingerprint } from './workflow-install-fingerprint.mjs'
import { sha256 } from '../media/assets.mjs'
import { backupGenerationSourceScope } from './generation-source-backup.mjs'
import { parseJsonArray, parseJsonObject } from '../utils/json.mjs'

function remapGroupRef(value, groupIdToBackupId) {
  const mapped = groupIdToBackupId.get(Number(value))
  return mapped === undefined ? value : mapped
}

function remapSettingsSnapshot(snapshot, maps) {
  const { groupIdToBackupId, itemIdToBackupId, categoryIdToBackupId = new Map(), smartViewIdToBackupId = new Map() } = maps
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return snapshot
  const next = { ...snapshot }
  if (next.defaultGroupId !== undefined) next.defaultGroupId = remapGroupRef(next.defaultGroupId, groupIdToBackupId)
  const scope = next.generationSourceScope
  if (scope && typeof scope === 'object') {
    next.generationSourceScope = backupGenerationSourceScope(scope, categoryIdToBackupId, groupIdToBackupId, smartViewIdToBackupId, itemIdToBackupId)
  }
  return next
}

function remapWorkflowSetup(setup, maps) {
  const { itemIdToBackupId } = maps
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
      installation.items = installation.items.map((item) => ({
        ...item,
        backupId: itemIdToBackupId.get(Number(item.id)) ?? null,
        id: itemIdToBackupId.get(Number(item.id)) ?? item.id,
      }))
    }
    next._installation = installation
  }
  return next
}

export async function loadBackupWorkflowRows(conn) {
  const [workflowInstanceRows] = await conn.query(`
    SELECT id, workflow_key, workflow_version, name, status, current_step, group_id, content_mode,
      installed_item_ids_json, setup_json, effective_config_json, definition_snapshot_json,
      install_request_id,
      DATE_FORMAT(completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
      DATE_FORMAT(archived_at, '%Y-%m-%d %H:%i:%s') AS archived_at,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM workflow_instances
    ORDER BY id ASC
  `)
  const [workflowGroupRows] = await conn.query(`
    SELECT g.id, g.name, g.description, g.category_id, g.sort_order, g.display_config_json, g.field_schema_json,
      g.archived, g.parent_group_id, g.content_mode
    FROM material_groups g WHERE g.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM workflow_instances w WHERE w.group_id = g.id)
  `)
  return { workflowInstanceRows, workflowGroupRows }
}

export function createBackupWorkflowInstances(rows, maps) {
  const { groupIdToBackupId, itemIdToBackupId } = maps
  const groupsById = new Map((rows.workflowGroupRows ?? []).map((row) => [Number(row.id), row]))
  return (rows.workflowInstanceRows ?? []).map((row) => {
    const ids = parseJsonArray(row.installed_item_ids_json)
    const setup = remapWorkflowSetup(parseJsonObject(row.setup_json), maps)
    if (setup._installation) {
      const group = groupsById.get(Number(row.group_id))
      // 只允许恢复时重映射未被用户修改的安装快照，不能把编辑过的库重新标成可安全删除。
      setup._installation.groupUnchangedAtBackup = Boolean(group)
        && setup._installation.groupFingerprint === groupInstallFingerprint(sha256, group)
    }
    return {
      backupId: `workflow-${row.id}`,
      workflowKey: row.workflow_key,
      workflowVersion: Number(row.workflow_version),
      name: row.name,
      status: row.status,
      currentStep: row.current_step,
      groupBackupId: row.group_id === null ? null : groupIdToBackupId.get(Number(row.group_id)) ?? null,
      contentMode: row.content_mode,
      installedItemBackupIds: ids
        .map((id) => itemIdToBackupId.get(Number(id)))
        .filter(Boolean),
      setup,
      effectiveConfig: parseJsonObject(row.effective_config_json),
      definitionSnapshot: parseJsonObject(row.definition_snapshot_json),
      installRequestId: row.install_request_id,
      completedAt: row.completed_at,
      archivedAt: row.archived_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  })
}
