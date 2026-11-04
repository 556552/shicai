import { materialLeafGroupSql } from '../runtime/material-hierarchy.mjs'
import { insertInitialMaterialSourceArtifacts } from '../runtime/source-artifacts.mjs'

const WORKFLOW_SETTING_KEYS = [
  'defaultGroupId',
  'generationSourceScope',
  'defaultAllowRepeat',
  'defaultOutputFormat',
  'includeIndex',
]

function parseJson(value, fallback) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    return parsed === null || parsed === undefined ? fallback : parsed
  } catch {
    return fallback
  }
}

function workflowInstance(row) {
  return {
    id: Number(row.id),
    workflowKey: row.workflow_key,
    workflowVersion: Number(row.workflow_version ?? 1),
    name: row.name,
    status: row.status,
    currentStep: row.current_step,
    groupId: row.group_id === null ? null : Number(row.group_id),
    groupName: row.group_name ?? null,
    contentMode: row.content_mode,
    installedItemIds: parseJson(row.installed_item_ids_json, []).map(Number).filter(Number.isFinite),
    setup: parseJson(row.setup_json, {}),
    config: parseJson(row.effective_config_json, {}),
    definition: parseJson(row.definition_snapshot_json, {}),
    completedAt: row.completed_at ?? null,
    archivedAt: row.archived_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function loadInstance(conn, id) {
  const [rows] = await conn.execute(
    `SELECT w.*, g.name AS group_name
     FROM workflow_instances w
     LEFT JOIN material_groups g ON g.id = w.group_id AND g.deleted_at IS NULL
     WHERE w.id = ? LIMIT 1`,
    [id],
  )
  return rows[0] ? workflowInstance(rows[0]) : null
}

async function nextGroupName(conn, requestedName) {
  const base = `${requestedName}`.trim().slice(0, 110) || '场景素材库'
  // 软删除库仍受旧版全名唯一键保护；名称规划也包含匹配的软删除行，避免撤销后重建撞键。
  // 只锁本次命名范围；唯一键仍负责同名竞争，不锁住所有客户的素材库。
  const prefix = `${base.replace(/[\\%_]/g, (value) => `\\${value}`)} %`
  const [rows] = await conn.query(
    "SELECT name FROM material_groups WHERE name = ? OR name LIKE ? ESCAPE '\\\\' FOR UPDATE", [base, prefix],
  )
  const names = new Set(rows.map((row) => `${row.name}`))
  if (!names.has(base)) return base
  for (let index = 2; index <= 999; index += 1) {
    const suffix = ` ${index}`
    const candidate = `${base.slice(0, 120 - suffix.length)}${suffix}`
    if (!names.has(candidate)) return candidate
  }
  return `${base.slice(0, 100)} ${Date.now()}`
}

function groupInstallFingerprint(sha256, row) {
  return sha256(JSON.stringify({
    name: row.name,
    categoryId: row.category_id === null ? null : Number(row.category_id),
    sortOrder: Number(row.sort_order ?? 0),
    displayConfigJson: row.display_config_json ?? null,
    fieldSchemaJson: row.field_schema_json ?? null,
    archived: Number(row.archived ?? 0),
    parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id),
    contentMode: row.content_mode === 'modules' ? 'modules' : 'direct',
  }))
}

function itemInstallFingerprint(sha256, row) {
  return sha256(JSON.stringify({
    title: row.title ?? null,
    text: row.value,
    tagsJson: row.tags_json ?? null,
    enabled: Number(row.enabled ?? 0),
    weight: Number(row.weight ?? 0),
    contentHash: row.content_hash ?? null,
    sourceMetaJson: row.source_meta_json ?? null,
    customFieldsJson: row.custom_fields_json ?? null,
  }))
}

function workflowSettingsSnapshot(settings) {
  const defaultGroupId = Math.floor(Number(settings.defaultGroupId))
  return {
    defaultGroupId: Number.isSafeInteger(defaultGroupId) && defaultGroupId > 0 ? defaultGroupId : null,
    generationSourceScope: parseJson(JSON.stringify(settings.generationSourceScope), null),
    defaultAllowRepeat: settings.defaultAllowRepeat === true,
    defaultOutputFormat: `${settings.defaultOutputFormat ?? 'lines'}`,
    includeIndex: settings.includeIndex === true,
  }
}

function sameSettingValue(left, right) {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

function workflowSettingsPair(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (!value.before || typeof value.before !== 'object' || !value.after || typeof value.after !== 'object') return null
  return { before: value.before, after: value.after }
}

async function restoreWorkflowSettings(conn, installationSnapshot, removedGroupId, loadSettings, saveSettingsToDb) {
  const current = await loadSettings(conn)
  const next = { ...current }
  const settingsPair = workflowSettingsPair(installationSnapshot?.settings)
  let settingsRestored = false
  let userSettingsPreserved = false

  if (settingsPair) {
    const before = settingsPair.before
    const after = settingsPair.after
    for (const key of WORKFLOW_SETTING_KEYS) {
      if (sameSettingValue(before[key], after[key])) continue
      if (sameSettingValue(current[key], after[key])) {
        next[key] = before[key]
        settingsRestored = true
      } else {
        userSettingsPreserved = true
      }
    }
  }

  const [activeGroupRows] = await conn.query(
    `SELECT g.id FROM material_groups g WHERE ${materialLeafGroupSql()} ORDER BY g.id`,
  )
  const activeGroupIds = new Set(activeGroupRows.map((row) => Number(row.id)))
  const firstActiveGroupId = activeGroupRows[0] ? Number(activeGroupRows[0].id) : null
  if (next.defaultGroupId && !activeGroupIds.has(Number(next.defaultGroupId))) {
    next.defaultGroupId = firstActiveGroupId
    settingsRestored = true
  }
  const fallbackGroupId = activeGroupIds.has(Number(next.defaultGroupId))
    ? Number(next.defaultGroupId)
    : firstActiveGroupId
  if (next.generationSourceScope?.kind === 'group'
    && !activeGroupIds.has(Number(next.generationSourceScope.groupId))) {
    next.generationSourceScope = fallbackGroupId
      ? { kind: 'group', categoryId: null, groupId: fallbackGroupId }
      : null
    settingsRestored = true
  } else if (next.generationSourceScope?.kind === 'custom') {
    const currentGroupIds = Array.isArray(next.generationSourceScope.groupIds)
      ? next.generationSourceScope.groupIds
      : []
    const groupIds = currentGroupIds.filter((id) => activeGroupIds.has(Number(id)))
    if (!Array.isArray(next.generationSourceScope.groupIds) || groupIds.length !== currentGroupIds.length) {
      next.generationSourceScope = groupIds.length
        ? { kind: 'custom', groupIds }
        : fallbackGroupId ? { kind: 'group', categoryId: null, groupId: fallbackGroupId } : null
      settingsRestored = true
    }
  }

  // 旧实例没有设置快照；至少清理被撤销素材库的引用，避免留下不可用默认项。
  if (!settingsPair && removedGroupId && Number(current.defaultGroupId) === removedGroupId) {
    next.defaultGroupId = fallbackGroupId
    next.generationSourceScope = fallbackGroupId
      ? { kind: 'group', categoryId: null, groupId: fallbackGroupId }
      : null
    settingsRestored = true
  }
  if (settingsRestored) await saveSettingsToDb(conn, next)
  return { settingsRestored, userSettingsPreserved }
}

export function createWorkflowsRepository(ctx) {
  const {
    actorLabel,
    loadSettings,
    mergedTagsJson,
    normalizeGroupDisplayConfig,
    sha256,
    saveSettingsToDb,
    syncMaterialGroupTags,
    withConfiguredConn,
    withConfiguredReadConn,
    writeOperationJournal,
  } = ctx
  const withReadConn = withConfiguredReadConn ?? withConfiguredConn

  return {
    async load_workflow_launcher_state() {
      return withReadConn(async (conn) => {
        const [[preferenceRows], [countRows], [instanceRows]] = await Promise.all([
          conn.query('SELECT * FROM workflow_launcher_preferences WHERE id = 1 LIMIT 1'),
          conn.query(`
            SELECT
              (SELECT EXISTS(SELECT 1 FROM material_items WHERE deleted_at IS NULL)) AS item_count,
              (SELECT EXISTS(SELECT 1 FROM generation_history WHERE deleted_at IS NULL)) AS history_count,
              (SELECT EXISTS(SELECT 1
               FROM workflow_instances w
               INNER JOIN material_groups g ON g.id = w.group_id
               WHERE w.status = 'ready' AND ${materialLeafGroupSql()})) AS workflow_count
          `),
          conn.query(`
            SELECT w.*, g.name AS group_name
            FROM workflow_instances w
            INNER JOIN material_groups g ON g.id = w.group_id
            WHERE w.status = 'ready' AND ${materialLeafGroupSql()}
            ORDER BY w.updated_at DESC, w.id DESC
            LIMIT 12
          `),
        ])
        const preference = preferenceRows[0] ?? {}
        const counts = countRows[0] ?? {}
        return {
          mode: ['off', 'manual', 'first-run'].includes(preference.launcher_mode)
            ? preference.launcher_mode
            : 'first-run',
          onboardingVersion: Number(preference.onboarding_version ?? 0),
          dismissedAt: preference.dismissed_at ?? null,
          completedAt: preference.completed_at ?? null,
          eligibleForFirstRun: Number(counts.item_count ?? 0) === 0
            && Number(counts.history_count ?? 0) === 0
            && Number(counts.workflow_count ?? 0) === 0,
          instances: instanceRows.map(workflowInstance),
        }
      })
    },

    async install_workflow(payload, req) {
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        try {
          if (payload.requestId) {
            const [existingRows] = await conn.execute(
              'SELECT id FROM workflow_instances WHERE install_request_id = ? FOR UPDATE',
              [payload.requestId],
            )
            if (existingRows[0]) {
              const instance = await loadInstance(conn, Number(existingRows[0].id))
              await conn.commit()
              return { instance, reused: true, message: '工作流已创建，无需重复安装' }
            }
          }

          const settingsBefore = await loadSettings(conn)
          const groupName = await nextGroupName(conn, payload.groupName)
          const displayConfig = normalizeGroupDisplayConfig(payload.config.display)
          const randomConfig = payload.config.random && typeof payload.config.random === 'object'
            ? payload.config.random
            : {}
          const requestedCount = Math.max(1, Math.min(500, Math.floor(Number(randomConfig.countRequested) || 1)))
          // 不重复场景不能请求超过当前素材池的数量，确保首次创建后即可直接运行。
          const effectiveCount = randomConfig.allowRepeat === true
            ? requestedCount
            : Math.min(requestedCount, Math.max(1, payload.items.length))
          const effectiveConfig = {
            ...payload.config,
            random: { ...randomConfig, countRequested: effectiveCount },
            display: displayConfig,
          }
          const [groupResult] = await conn.execute(
            'INSERT INTO material_groups (name, display_config_json) VALUES (?, ?)',
            [groupName, JSON.stringify(displayConfig)],
          )
          const groupId = Number(groupResult.insertId)
          const [groupSnapshotRows] = await conn.execute(
            `SELECT name, category_id, sort_order, display_config_json, field_schema_json, archived, parent_group_id, content_mode
             FROM material_groups WHERE id = ? LIMIT 1`,
            [groupId],
          )
          const groupFingerprint = groupInstallFingerprint(sha256, groupSnapshotRows[0])
          const [instanceResult] = await conn.execute(
            `INSERT INTO workflow_instances
              (workflow_key, workflow_version, name, status, current_step, group_id, content_mode,
               installed_item_ids_json, setup_json, effective_config_json, definition_snapshot_json,
               install_request_id, completed_at)
             VALUES (?, ?, ?, 'ready', 'ready', ?, ?, '[]', ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
            [
              payload.workflowKey,
              payload.workflowVersion,
              payload.name,
              groupId,
              payload.contentMode,
              JSON.stringify(payload.setup),
              JSON.stringify(effectiveConfig),
              JSON.stringify(payload.definition),
              payload.requestId,
            ],
          )
          const instanceId = Number(instanceResult.insertId)
          const installedItemIds = []
          const installedItemFingerprints = []
          const autoIncrementStep = conn.driver === 'mysql'
            ? Number((await conn.query('SELECT @@auto_increment_increment AS value'))[0][0]?.value ?? 1) || 1
            : 1
          const preparedItems = payload.items.map((item, index) => {
            const contentHash = sha256(JSON.stringify({ text: item.text, images: [] }))
            const sourceMeta = {
              source: 'workflow_launcher',
              workflowInstanceId: instanceId,
              workflowKey: payload.workflowKey,
              seedIndex: index + 1,
              contentMode: payload.contentMode,
            }
            const tagsJson = mergedTagsJson(item.tags, item.title, item.text)
            const sourceMetaJson = JSON.stringify(sourceMeta)
            return { contentHash, item, sourceMetaJson, tagsJson }
          })
          for (let offset = 0; offset < preparedItems.length; offset += 500) {
            const batch = preparedItems.slice(offset, offset + 500)
            const [itemResult] = await conn.query(
              `INSERT INTO material_items
                (group_id, item_type, title, value, tags_json, enabled, weight, content_hash,
                 source_meta_json, custom_fields_json)
               VALUES ?`,
              [batch.map(({ contentHash, item, sourceMetaJson, tagsJson }) => [
                groupId, 'text', item.title, item.text, tagsJson, 1, 1, contentHash, sourceMetaJson, '{}',
              ])],
            )
            const firstId = Number(itemResult.insertId)
            if (!firstId) throw new Error('工作流素材写入后无法确定记录编号')
            batch.forEach(({ contentHash, item, sourceMetaJson, tagsJson }, index) => {
              const itemId = firstId + index * autoIncrementStep
              installedItemIds.push(itemId)
              installedItemFingerprints.push({
                id: itemId,
                fingerprint: itemInstallFingerprint(sha256, {
                  title: item.title, value: item.text, tags_json: tagsJson, enabled: 1, weight: 1,
                  content_hash: contentHash, source_meta_json: sourceMetaJson, custom_fields_json: '{}',
                }),
              })
            })
          }
          await insertInitialMaterialSourceArtifacts(conn, preparedItems.map(({ item }, index) => ({
            itemId: installedItemIds[index], source: null, canonicalText: item.text, assets: [],
          })))
          const outputFormat = ['lines', 'comma', 'space', 'tab', 'table', 'template'].includes(randomConfig.outputFormat)
            ? randomConfig.outputFormat
            : settingsBefore.defaultOutputFormat
          const settingsAfter = {
            ...settingsBefore,
            defaultGroupId: groupId,
            generationSourceScope: { kind: 'group', categoryId: null, groupId },
            defaultAllowRepeat: typeof randomConfig.allowRepeat === 'boolean'
              ? randomConfig.allowRepeat
              : settingsBefore.defaultAllowRepeat,
            defaultOutputFormat: outputFormat,
            includeIndex: typeof randomConfig.includeIndex === 'boolean'
              ? randomConfig.includeIndex
              : settingsBefore.includeIndex,
          }
          await conn.execute(
            'UPDATE workflow_instances SET installed_item_ids_json = ?, setup_json = ? WHERE id = ?',
            [
              JSON.stringify(installedItemIds),
              JSON.stringify({
                ...payload.setup,
                _installation: {
                  groupFingerprint,
                  items: installedItemFingerprints,
                  settings: {
                    version: 1,
                    before: workflowSettingsSnapshot(settingsBefore),
                    after: workflowSettingsSnapshot(settingsAfter),
                  },
                },
              }),
              instanceId,
            ],
          )
          await syncMaterialGroupTags(conn, groupId)
          await saveSettingsToDb(conn, settingsAfter)
          await conn.execute(
            `UPDATE workflow_launcher_preferences
             SET onboarding_version = GREATEST(onboarding_version, 1), completed_at = CURRENT_TIMESTAMP,
               dismissed_at = NULL
             WHERE id = 1`,
          )
          await writeOperationJournal(conn, {
            action: 'install_workflow',
            targetType: 'workflow_instance',
            actorLabel: actor,
            reversible: false,
            summary: `创建工作流：${payload.name}`,
            payload: { workflowKey: payload.workflowKey, requestId: payload.requestId },
            after: { instanceId, groupId, itemIds: installedItemIds },
          })
          await conn.commit()
          return {
            instance: await loadInstance(conn, instanceId),
            reused: false,
            message: `“${payload.name}”已准备好`,
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async dismiss_workflow_launcher(payload) {
      return withConfiguredConn(async (conn) => {
        const action = payload.action
        if (action === 'reset') {
          await conn.execute(
            `UPDATE workflow_launcher_preferences
             SET launcher_mode = ?, onboarding_version = 0, dismissed_at = NULL, completed_at = NULL
             WHERE id = 1`,
            [payload.mode],
          )
        } else {
          await conn.execute(
            `UPDATE workflow_launcher_preferences
             SET launcher_mode = ?, onboarding_version = GREATEST(onboarding_version, ?),
               dismissed_at = CASE WHEN ? = 'dismiss' THEN CURRENT_TIMESTAMP ELSE dismissed_at END,
               completed_at = CASE WHEN ? = 'complete' THEN CURRENT_TIMESTAMP ELSE completed_at END
             WHERE id = 1`,
            [payload.mode, payload.onboardingVersion, action, action],
          )
        }
        return { message: action === 'reset' ? '首次使用引导已重置' : '工作流入口偏好已保存' }
      })
    },

    async undo_workflow_install(payload, req) {
      return withConfiguredConn(async (conn) => {
        const actor = actorLabel(req, payload)
        await conn.beginTransaction()
        try {
          const [rows] = await conn.execute(
            'SELECT * FROM workflow_instances WHERE id = ? FOR UPDATE',
            [payload.instanceId],
          )
          if (!rows[0]) throw new Error('工作流实例不存在')
          if (rows[0].status === 'undone') {
            await conn.commit()
            return { groupRemoved: true, message: '本次工作流创建已撤销' }
          }
          const groupId = Number(rows[0].group_id)
          const installedIds = parseJson(rows[0].installed_item_ids_json, []).map(Number).filter(Number.isFinite)
          const installationSnapshot = parseJson(rows[0].setup_json, {})._installation
          const expectedSnapshots = Array.isArray(installationSnapshot?.items) ? installationSnapshot.items : null
          const [itemRows] = groupId
            ? await conn.execute(
                `SELECT id, title, value, tags_json, enabled, weight, content_hash, source_meta_json, custom_fields_json
                 FROM material_items WHERE group_id = ? AND deleted_at IS NULL FOR UPDATE`,
                [groupId],
              )
            : [[]]
          const [groupRows] = groupId
            ? await conn.execute(
                `SELECT name, category_id, sort_order, display_config_json, field_schema_json, archived, parent_group_id, content_mode
                 FROM material_groups WHERE id = ? AND deleted_at IS NULL FOR UPDATE`,
                [groupId],
              )
            : [[]]
          const currentIds = itemRows.map((row) => Number(row.id)).sort((left, right) => left - right)
          const expectedIds = [...installedIds].sort((left, right) => left - right)
          const fingerprintsById = new Map((expectedSnapshots ?? []).map((entry) => [Number(entry.id), entry.fingerprint]))
          const canRemoveGroup = Boolean(groupId)
            && groupRows[0]
            && typeof installationSnapshot?.groupFingerprint === 'string'
            && groupInstallFingerprint(sha256, groupRows[0]) === installationSnapshot.groupFingerprint
            && expectedSnapshots !== null
            && expectedSnapshots.length === expectedIds.length
            && currentIds.length === expectedIds.length
            && currentIds.every((id, index) => id === expectedIds[index])
            && itemRows.every((row) => fingerprintsById.get(Number(row.id)) === itemInstallFingerprint(sha256, row))
          if (canRemoveGroup) {
            await conn.execute(
              'UPDATE material_items SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE group_id = ? AND deleted_at IS NULL',
              [actor, groupId],
            )
            await conn.execute(
              'UPDATE material_groups SET deleted_at = CURRENT_TIMESTAMP, deleted_by = ? WHERE id = ? AND deleted_at IS NULL',
              [actor, groupId],
            )
            await syncMaterialGroupTags(conn, groupId)
          }
          const settingsResult = await restoreWorkflowSettings(
            conn,
            installationSnapshot,
            canRemoveGroup ? groupId : null,
            loadSettings,
            saveSettingsToDb,
          )
          await conn.execute(
            `UPDATE workflow_instances
             SET status = ?, current_step = 'closed', archived_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [canRemoveGroup ? 'undone' : 'archived', payload.instanceId],
          )
          await writeOperationJournal(conn, {
            action: 'undo_workflow_install',
            targetType: 'workflow_instance',
            actorLabel: actor,
            reversible: false,
            summary: canRemoveGroup ? `撤销工作流：${rows[0].name}` : `归档工作流：${rows[0].name}`,
            payload: { instanceId: payload.instanceId, reason: payload.reason },
            before: { groupId, itemIds: installedIds },
            after: settingsResult,
          })
          await conn.commit()
          return {
            groupRemoved: canRemoveGroup,
            message: `${canRemoveGroup
              ? '本次创建的素材库已移入回收站'
              : '素材库已有后续修改，已保留内容并仅归档工作流'}${settingsResult.userSettingsPreserved
              ? '；您后续调整的设置已保留'
              : settingsResult.settingsRestored ? '，安装前设置已恢复' : ''}`,
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }
}