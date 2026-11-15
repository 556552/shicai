import { materialGroupDescendantIdsSql, materialLeafGroupSql, usableMaterialGroupSql } from '../runtime/material-hierarchy.mjs'
import { normalizeMaterialGroupOrderIds } from '../../shared/materialGroupOrdering.mjs'
import { rankSearchTexts } from '../search/lexical-ranking.mjs'
import { runDocumentTask } from '../runtime/document-task-client.mjs'
import { syncItemTags } from '../runtime/tags.mjs'
import { ACCESS_TOKEN_TTL_MS, BOOKMARK_TOKEN_TTL_MS } from '../runtime/config.mjs'
import {
  loadOpenCapabilitySettings,
  publicOpenCapabilitySettings,
  resolveOpenCapabilitySettings,
  saveOpenCapabilitySettings,
  testOpenWebhook,
} from '../runtime/open-capabilities.mjs'
import { fetchWebDocument } from '../runtime/web-document.mjs'
import {
  loadWebhookDeliveries,
  retryWebhookDelivery,
} from '../runtime/webhook-delivery.mjs'
import { loadObjectVersionSnapshot } from '../runtime/object-versions.mjs'
import { insertMaterialSourceArtifact } from '../runtime/source-artifacts.mjs'
import { runHybridGlobalSearch } from '../search/hybrid-search.mjs'
import { SEARCH_CONFIG } from '../search/config.mjs'
import { loadSearchIndexOverview, requestSearchIndexRebuild } from '../search/indexer.mjs'
import {
  mutationRequestAlreadyApplied,
  mutationRequestHash,
  normalizeClientRequestId,
} from '../runtime/idempotency.mjs'
import {
  loadSettings as loadSettingsFromDb,
  normalizePinnedMaterialGroupIds,
  settingsAffectMemoryData,
  settingsAffectMemoryPlans,
} from '../db/settings.mjs'
import { isDatabaseConfigLocked } from '../db/config.mjs'
import { httpError } from '../utils/errors.mjs'

async function replayMaterialGroupOrder(conn, previous, patch, move) {
  const { sourceId, targetId, position, globalPinnedOrder } = move
  const [groups] = await conn.query(`SELECT g.id, g.category_id, g.parent_group_id FROM material_groups g WHERE ${usableMaterialGroupSql()} ORDER BY g.sort_order, g.id`)
  const source = groups.find((group) => Number(group.id) === sourceId)
  const target = groups.find((group) => Number(group.id) === targetId)
  const pins = previous.pinnedMaterialGroupIds ?? []
  const pinned = pins.includes(sourceId)
  const key = pinned ? 'pinnedMaterialGroupIds' : 'materialGroupOrderIds'
  const sameScope = source && target && source.parent_group_id === target.parent_group_id
    && (source.parent_group_id != null || source.category_id === target.category_id)
  if (!source || !target || sourceId === targetId || pinned !== pins.includes(targetId)
    || (globalPinnedOrder ? !pinned : !sameScope) || !Array.isArray(patch[key])) {
    throw httpError('素材库排序范围已变化，请刷新后重试', 409)
  }
  // 在已加锁的最新顺序上应用本次拖动，保留其他设备对其余素材库的排序。
  const ids = pinned ? pins : normalizeMaterialGroupOrderIds([...(previous.materialGroupOrderIds ?? []), ...groups.map((group) => group.id)])
  const next = ids.filter((id) => id !== sourceId)
  next.splice(next.indexOf(targetId) + (position === 'after' ? 1 : 0), 0, sourceId)
  return { [key]: next }
}

async function replayMaterialGroupPin(conn, previous, { groupId, pinned }) {
  const pins = normalizePinnedMaterialGroupIds(previous.pinnedMaterialGroupIds)
  if (!pinned) return { pinnedMaterialGroupIds: pins.filter((id) => id !== groupId) }
  const ids = [groupId, ...pins]
  const [groups] = await conn.query(`SELECT g.id FROM material_groups g WHERE g.id IN (${ids.map(() => '?').join(',')}) AND ${usableMaterialGroupSql()}`, ids)
  const usableIds = new Set(groups.map((group) => Number(group.id)))
  if (!usableIds.has(groupId)) throw httpError('素材库已不可用，请刷新后重试', 409)
  const current = pins.filter((id) => usableIds.has(id))
  if (current.includes(groupId)) return { pinnedMaterialGroupIds: current }
  const next = normalizePinnedMaterialGroupIds([groupId, ...current])
  if (next.length === current.length) throw httpError(`最多置顶 ${current.length} 个素材库，请先取消一个`, 409)
  return { pinnedMaterialGroupIds: next }
}

async function replayMaterialGroupRemoval(conn, previous, { groupId }) {
  const [groups] = await conn.execute(`SELECT g.id, (${usableMaterialGroupSql()}) AS usable FROM material_groups g WHERE g.id IN (${materialGroupDescendantIdsSql()})`, [groupId])
  // 删除响应之后也可能已有设备恢复该库；这时保留最新顺序与置顶。
  if (groups.some((group) => Number(group.id) === groupId && Number(group.usable) === 1)) return {}
  const removedIds = new Set([groupId, ...groups.filter((group) => Number(group.usable) !== 1).map((group) => Number(group.id))])
  return {
    pinnedMaterialGroupIds: normalizePinnedMaterialGroupIds(previous.pinnedMaterialGroupIds).filter((id) => !removedIds.has(id)),
    materialGroupOrderIds: normalizeMaterialGroupOrderIds(previous.materialGroupOrderIds).filter((id) => !removedIds.has(id)),
  }
}

export function createAccessRepository(ctx) {
  const {
    DEFAULT_SETTINGS,
    MEMORY_ALGORITHM_VERSION,
    actorLabel,
    appData,
    appResources,
    assertAccessNotLocked,
    clearAccessFailures,
    ensureDatabase,
    errorMessage,
    historyLikePattern,
    issueAccessToken,
    jsonText,
    loadAccessAudit,
    loadSettings: ctxLoadSettings,
    mergeStoredPassword,
    mergedTagsJson,
    normalizeDesiredRetention,
    normalizeMemoryAlgorithmMode,
    normalizeGroupDisplayConfig,
    groupExists,
    parseJsonObject,
    recordAccessFailure,
    requestAccessCanWrite,
    requestAccessToken,
    revokeAccessSessions,
    saveAccessMode,
    saveSettingsToDb,
    sha256,
    sourceDeviceLabel,
    testMysqlConnection,
    updateAutomationTask,
    verifyAccessPassword,
    verifyAccessToken,
    withConfiguredConn,
    withConfiguredReadConn,
    writeDataVersion,
    writeOperationJournal,
    writeDbConfig,
  } = ctx
  const loadSettings = ctxLoadSettings ?? loadSettingsFromDb
  const withReadConn = withConfiguredReadConn ?? withConfiguredConn
  let databaseInitializationQueue = Promise.resolve()

  const accessCommands = {
    async access_status(_payload, req) {
      const token = requestAccessToken(req)
      const authenticated = verifyAccessToken(token, req)
      return {
        required: Boolean(ctx.accessConfig?.required),
        authenticated,
        readOnly: Boolean(ctx.accessConfig?.readOnly),
        writable: !ctx.accessConfig?.required || (authenticated && requestAccessCanWrite(req, token)),
      }
    },

    async verify_access(payload, req) {
      assertAccessNotLocked(req)
      if (!ctx.accessConfig?.required) {
        return { token: issueAccessToken(req, { writable: true }), message: '无需访问密码' }
      }
      if (!await verifyAccessPassword(payload.password, req)) {
        recordAccessFailure(req, 'password')
        const error = new Error('访问密码不正确')
        error.statusCode = 401
        throw error
      }
      clearAccessFailures(req)
      return {
        token: issueAccessToken(req, { writable: true }),
        message: '验证成功',
      }
    },

    async load_access_audit(payload, req) {
      const audit = loadAccessAudit(req, payload)
      try {
        return await withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT device_uid, device_name, session_uid, issued_at, expires_at, revoked_at,
             last_seen_at, last_transport, last_pending_count, last_retry_count,
             oldest_pending_at, sync_count
           FROM feedback_watch_devices
           WHERE revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)
           ORDER BY COALESCE(last_seen_at, issued_at) DESC LIMIT ?`,
          [Math.max(1, Math.min(100, Number(payload.sessionLimit) || 50))],
        )
        const watchSessions = rows.map((row) => ({
          id: `${row.session_uid}`,
          current: false,
          writable: true,
          scope: 'feedback-watch',
          ip: '',
          userAgent: `${row.device_name}`,
          createdIp: '',
          createdUserAgent: `${row.device_name}`,
          lastIp: '',
          lastUserAgent: `${row.device_name}`,
          createdAt: new Date(row.issued_at).toISOString(),
          lastSeenAt: new Date(row.last_seen_at ?? row.issued_at).toISOString(),
          expiresAt: new Date(row.expires_at).toISOString(),
          revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
          deviceId: `${row.device_uid}`,
          deviceName: `${row.device_name}`,
          lastTransport: row.last_transport ?? null,
          pendingCount: Number(row.last_pending_count ?? 0),
          retryCount: Number(row.last_retry_count ?? 0),
          oldestPendingAt: row.oldest_pending_at ? new Date(row.oldest_pending_at).toISOString() : null,
          syncCount: Number(row.sync_count ?? 0),
        }))
          return { ...audit, sessions: [...audit.sessions, ...watchSessions] }
        })
      } catch {
        // 访问审计在数据库尚未配置时仍应展示本机浏览器会话。
        return audit
      }
    },

    async revoke_access_sessions(payload, req) {
      // 没有数据库适配器的嵌入式场景仍可管理纯浏览器会话；已配置数据库时，Watch 撤销失败必须显式返回错误。
      if (typeof withConfiguredConn !== 'function') return revokeAccessSessions(req, payload)
      const databaseRevokedCount = await withConfiguredConn(async (conn) => {
        const [result] = payload.mode === 'session'
          ? await conn.execute(
              `UPDATE feedback_watch_devices SET revoked_at = CURRENT_TIMESTAMP(3)
               WHERE session_uid = ? AND revoked_at IS NULL`,
              [payload.sessionId],
            )
          : await conn.query(
              `UPDATE feedback_watch_devices SET revoked_at = CURRENT_TIMESTAMP(3)
               WHERE revoked_at IS NULL`,
            )
        return Number(result.affectedRows ?? 0)
      })
      const memoryResult = revokeAccessSessions(req, payload)
      const revokedCount = Number(memoryResult.revokedCount ?? 0) + databaseRevokedCount
      return {
        revokedCount,
        message: revokedCount ? `已登出 ${revokedCount} 个会话` : '没有需要登出的会话',
      }
    },

    async save_access_mode(payload) {
      return saveAccessMode(payload)
    },

    async issue_api_token(_payload, req) {
      const writable = requestAccessCanWrite(req)
      const token = issueAccessToken(req, { writable })
      const bookmarkToken = issueAccessToken(req, {
        writable,
        scope: 'bookmarklet',
        allowedCommands: ['bookmark_save'],
        ttlMs: BOOKMARK_TOKEN_TTL_MS,
        replaceScope: true,
      })
      return {
        token,
        bookmarkToken,
        headerName: 'x-access-token',
        expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_MS).toISOString(),
        bookmarkExpiresAt: new Date(Date.now() + BOOKMARK_TOKEN_TTL_MS).toISOString(),
        message: 'API token 已签发',
      }
    },

    async load_open_capabilities() {
      return {
        settings: publicOpenCapabilitySettings(await loadOpenCapabilitySettings()),
      }
    },

    async save_open_capabilities(payload) {
      const settings = await saveOpenCapabilitySettings(payload.settings)
      return {
        settings: publicOpenCapabilitySettings(settings),
        message: '开放能力设置已保存',
      }
    },

    async test_open_webhook(payload) {
      const settings = payload.settings
        ? await resolveOpenCapabilitySettings(payload.settings)
        : await loadOpenCapabilitySettings()
      return testOpenWebhook(settings)
    },

    async load_webhook_deliveries(payload) {
      return loadWebhookDeliveries(payload)
    },

    async retry_webhook_delivery(payload) {
      return retryWebhookDelivery(payload.eventId)
    },

    async bookmark_save(payload, req) {
      const source = payload
      const title = `${source.title ?? ''}`.trim() || '网页摘录'
      const url = `${source.url ?? ''}`.trim()
      const selection = `${source.selection ?? ''}`
      const text = `${selection || source.text || source.html || ''}`
      if (!text.trim() && !url) throw new Error('没有可保存的网页文本')
      const value = text.trim() ? text : url
      const sourceMeta = {
        source: 'bookmarklet',
        title,
        url,
        savedAt: new Date().toISOString(),
      }
      const tags = Array.isArray(source.tags) && source.tags.length ? source.tags : ['web']
      return withConfiguredConn(async (conn) => {
        const [groups] = source.groupId
          ? await conn.execute(`SELECT g.id FROM material_groups g WHERE g.id = ? AND ${materialLeafGroupSql()} LIMIT 1`, [source.groupId])
          : await conn.execute(`SELECT g.id FROM material_groups g WHERE ${materialLeafGroupSql()} ORDER BY g.id ASC LIMIT 1`)
        const groupId = Number(groups[0]?.id)
        if (!groupId) throw new Error('请先创建可用素材库')
        const contentHash = sha256(JSON.stringify({ source: 'bookmarklet', url, value }))
        await conn.beginTransaction()
        try {
          await conn.execute('SELECT id FROM material_groups WHERE id = ? FOR UPDATE', [groupId])
          const [existing] = await conn.execute(
            'SELECT id FROM material_items WHERE group_id = ? AND content_hash = ? AND deleted_at IS NULL LIMIT 1',
            [groupId, contentHash],
          )
          if (existing.length) {
            await conn.commit()
            return {
              itemId: Number(existing[0].id),
              message: '网页文本已存在',
              data: await appData(groupId),
            }
          }
          const [result] = await conn.execute(
            `INSERT INTO material_items
              (group_id, item_type, title, value, tags_json, enabled, weight, content_hash, source_meta_json)
             VALUES (?, 'text', ?, ?, ?, 1, 1, ?, ?)`,
            [groupId, title, value, mergedTagsJson(tags, title, value), contentHash, jsonText(sourceMeta)],
          )
          const itemId = Number(result.insertId)
          await insertMaterialSourceArtifact(conn, itemId, null, value)
          await syncItemTags(conn, 'material', itemId, JSON.parse(mergedTagsJson(tags, title, value)))
          await writeOperationJournal(conn, {
            action: 'bookmark_save',
            targetType: 'material_item',
            actorLabel: actorLabel(req, source),
            summary: `保存网页文本：${title}`,
            payload: { groupId, url },
            after: { itemIds: [itemId] },
          })
          await conn.commit()
          return {
            itemId,
            message: '网页文本已保存',
            data: await appData(groupId),
          }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },

    async fetch_web_document(payload) {
      return fetchWebDocument(payload.url)
    },
  }

  const appCommands = {
    async load_app_data(payload) {
      return appData(payload.groupId ?? null, {
        deferResources: payload.deferResources === true,
        memorySummary: payload.memorySummary === true,
        materialQuery: payload.materialQuery,
        historyQuery: payload.historyQuery,
      })
    },

    async load_app_resources(payload) {
      return appResources(payload.groupId ?? null, payload)
    },

    async global_search(payload, req) {
      const parsed = parseGlobalSearchQuery(payload.query)
      const limit = Math.min(12, Math.max(3, Math.floor(Number(payload.limit) || 8)))
      if (!parsed.query) return emptyGlobalSearch(parsed)
      return runHybridGlobalSearch({
        signal: req?.searchSignal,
        withReadConn,
        parsed,
        limit,
        mode: payload.mode,
        loadLexical: (candidateLimit) => loadGlobalSearchResults(withReadConn, parsed, candidateLimit, historyLikePattern, req?.searchSignal),
      })
    },

    async load_search_index_status() {
      return withReadConn((conn) => loadSearchIndexOverview(conn, SEARCH_CONFIG))
    },

    async rebuild_search_index() {
      return requestSearchIndexRebuild(SEARCH_CONFIG)
    },

    async load_config_templates() {
      return withConfiguredConn((conn) => loadConfigTemplates(conn, parseJsonObject))
    },

    async save_config_template(payload, req) {
      const templateType = normalizeConfigTemplateType(payload.templateType ?? payload.template_type)
      const name = normalizeConfigTemplateName(payload.name)
      const description = normalizeConfigTemplateDescription(payload.description)
      const config = normalizeConfigTemplateConfig(templateType, payload.config, normalizeGroupDisplayConfig)
      const sourceGroupId = normalizeConfigTemplateGroupId(payload.sourceGroupId ?? payload.source_group_id)
      return withConfiguredConn(async (conn) => {
        if (sourceGroupId !== null && !(await groupExists(conn, sourceGroupId))) throw new Error('来源素材库不存在')
        const [existingRows] = await conn.execute(
          'SELECT id FROM config_templates WHERE template_type = ? AND name = ? LIMIT 1',
          [templateType, name],
        )
        const templateId = Number(existingRows[0]?.id ?? 0)
        const before = templateId ? await loadObjectVersionSnapshot(conn, 'config_template', templateId) : null
        await conn.execute(
          `INSERT INTO config_templates
             (template_type, name, description, config_json, source_group_id)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             description = VALUES(description),
             config_json = VALUES(config_json),
             source_group_id = VALUES(source_group_id)`,
          [templateType, name, description, JSON.stringify(config), sourceGroupId],
        )
        const [savedRows] = await conn.execute(
          'SELECT id FROM config_templates WHERE template_type = ? AND name = ? LIMIT 1',
          [templateType, name],
        )
        const savedId = Number(savedRows[0]?.id)
        const after = await loadObjectVersionSnapshot(conn, 'config_template', savedId)
        await writeDataVersion(conn, 'config_template', savedId, 'save_config_template', before, after, null, actorLabel(req, payload), {
          sourceDevice: sourceDeviceLabel(req, payload),
          targetKey: savedId,
          targetLabel: name,
        })
        return configTemplateMutation(conn, parseJsonObject, '模板已保存')
      })
    },

    async copy_config_template(payload, req) {
      const id = Number(payload.id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('模板不存在')
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM config_templates WHERE id = ? LIMIT 1', [id])
        const source = rows[0]
        if (!source) throw new Error('模板不存在')
        const name = await nextConfigTemplateCopyName(conn, source.template_type, source.name)
        const [result] = await conn.execute(
          `INSERT INTO config_templates
             (template_type, name, description, config_json, source_group_id)
           VALUES (?, ?, ?, ?, ?)`,
          [source.template_type, name, source.description ?? null, source.config_json, source.source_group_id ?? null],
        )
        const copiedId = Number(result.insertId)
        if (source.template_type === 'learning') {
          const copiedConfig = parseJsonObject(source.config_json)
          copiedConfig.id = `${copiedConfig.id || 'custom'}-copy-${copiedId}`
          await conn.execute(
            'UPDATE config_templates SET config_json = ? WHERE id = ?',
            [JSON.stringify(copiedConfig), copiedId],
          )
        }
        const after = await loadObjectVersionSnapshot(conn, 'config_template', copiedId)
        await writeDataVersion(conn, 'config_template', copiedId, 'copy_config_template', null, after, null, actorLabel(req, payload), {
          sourceDevice: sourceDeviceLabel(req, payload),
          targetKey: copiedId,
          targetLabel: name,
        })
        return configTemplateMutation(conn, parseJsonObject, '模板已复制')
      })
    },

    async delete_config_template(payload, req) {
      const id = Number(payload.id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('模板不存在')
      return withConfiguredConn(async (conn) => {
        const before = await loadObjectVersionSnapshot(conn, 'config_template', id)
        const [result] = await conn.execute('DELETE FROM config_templates WHERE id = ?', [id])
        if (!result.affectedRows) throw new Error('模板不存在')
        await writeDataVersion(conn, 'config_template', id, 'delete_config_template', before, { deleted: true }, null, actorLabel(req, payload), {
          sourceDevice: sourceDeviceLabel(req, payload),
          targetKey: id,
          targetLabel: before?.name,
        })
        return configTemplateMutation(conn, parseJsonObject, '模板已删除')
      })
    },

    async apply_config_template(payload, req) {
      const id = Number(payload.id)
      const targetGroupId = normalizeConfigTemplateGroupId(payload.targetGroupId ?? payload.target_group_id)
      const fallbackGroupId = normalizeConfigTemplateGroupId(payload.groupId ?? payload.group_id)
      if (!Number.isFinite(id) || id <= 0) throw new Error('模板不存在')
      return withConfiguredConn(async (conn) => {
        const [rows] = await conn.execute('SELECT * FROM config_templates WHERE id = ? LIMIT 1', [id])
        const row = rows[0]
        if (!row) throw new Error('模板不存在')
        if (row.template_type === 'display') {
          if (targetGroupId === null) throw new Error('请选择要应用的素材库')
          if (!(await groupExists(conn, targetGroupId))) throw new Error('目标素材库不存在')
          const config = normalizeConfigTemplateConfig('display', parseJsonObject(row.config_json), normalizeGroupDisplayConfig)
          const before = await loadObjectVersionSnapshot(conn, 'display_config', targetGroupId)
          await conn.execute(
            'UPDATE material_groups SET display_config_json = ? WHERE id = ?',
            [JSON.stringify(config), targetGroupId],
          )
          const after = await loadObjectVersionSnapshot(conn, 'display_config', targetGroupId)
          await writeDataVersion(conn, 'display_config', targetGroupId, 'apply_config_template', before, after, null, actorLabel(req, payload), {
            sourceDevice: sourceDeviceLabel(req, payload),
            targetKey: targetGroupId,
            targetLabel: after?.groupName,
          })
          return {
            message: '展示模板已应用',
            data: await appData(targetGroupId),
          }
        }
        return {
          message: row.template_type === 'random'
            ? '随机模板已准备应用'
            : row.template_type === 'scene'
              ? '场景模板包已准备应用'
              : row.template_type === 'learning' ? '学习方法已准备应用' : '导入模板已准备应用',
          data: await appData(targetGroupId ?? fallbackGroupId),
        }
      })
    },
  }

  const appConfigCommands = {
    async initialize_database(payload) {
      if (isDatabaseConfigLocked()) {
        throw httpError('当前部署已锁定数据库连接配置。请修改服务端环境变量后重启，或使用桌面端。', 403)
      }
      const pendingInitialization = databaseInitializationQueue.catch(() => undefined).then(async () => {
        const config = await mergeStoredPassword(payload.config)
        await ensureDatabase(config)
        await writeDbConfig(config)
        return appData(null)
      })
      // 中文注释：数据库初始化包含建库、迁移与配置切换，必须作为整体串行，避免并发请求后完成者覆盖先完成者。
      databaseInitializationQueue = pendingInitialization.catch(() => undefined)
      return pendingInitialization
    },

    async test_connection(payload) {
      try {
        return { ok: true, message: await testMysqlConnection(await mergeStoredPassword(payload.config)) }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    },

    async save_app_settings(payload) {
      const { materialGroupOrderMove, materialGroupPinChange, materialGroupOrderRemove, ...incomingSettings } = payload.settings
      const partial = payload.partial === true
      let settings = { ...DEFAULT_SETTINGS, ...incomingSettings }
      // 中文注释：可选 requestId 让超时重试不会把同一份设置写两遍；无编号时保持原写入语义。
      const requestId = normalizeClientRequestId(payload.requestId)
      const requestHash = requestId ? mutationRequestHash({ partial, settings: payload.settings }) : ''
      let memorySettingsChanged = false
      const data = await withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const previous = await loadSettings(conn, { forUpdate: partial })
          const nextSettings = partial
            ? { ...previous, ...incomingSettings }
            : { ...DEFAULT_SETTINGS, ...incomingSettings }
          if (await mutationRequestAlreadyApplied(conn, {
            requestId,
            commandName: 'save_app_settings',
            requestHash,
          })) {
            settings = previous
            await conn.commit()
            return appData(settings.defaultGroupId)
          }
          settings = nextSettings
          if (partial && (materialGroupOrderMove || materialGroupPinChange || materialGroupOrderRemove)) {
            // 旧服务器兼容数组可能来自过期快照，只用加锁后读取的顺序重放本次操作。
            let replayed
            if (materialGroupOrderMove) replayed = await replayMaterialGroupOrder(conn, previous, incomingSettings, materialGroupOrderMove)
            else if (materialGroupPinChange) replayed = await replayMaterialGroupPin(conn, previous, materialGroupPinChange)
            else replayed = await replayMaterialGroupRemoval(conn, previous, materialGroupOrderRemove)
            settings = { ...nextSettings, pinnedMaterialGroupIds: previous.pinnedMaterialGroupIds, materialGroupOrderIds: previous.materialGroupOrderIds, ...replayed }
          }
          await saveSettingsToDb(conn, settings)
          // 中文注释：只改默认登录库时不要全表改记忆计划；retention / 算法变了才写。
          if (settingsAffectMemoryPlans(previous, settings)) {
            await conn.execute('UPDATE memory_plans SET desired_retention = ?, algorithm_version = ? WHERE enabled = 1', [
              normalizeDesiredRetention(settings.memoryDesiredRetention),
              `${MEMORY_ALGORITHM_VERSION}:${normalizeMemoryAlgorithmMode(settings.memoryAlgorithmMode)}`,
            ])
          }
          memorySettingsChanged = settingsAffectMemoryData(previous, settings)
          await conn.commit()
        } catch (error) {
          await conn.rollback()
          throw error
        }
        return appData(settings.defaultGroupId)
      })
      if (!settings.memoryWebPushEnabled) {
        await updateAutomationTask('memory_reminder', { enabled: false })
      }
      // 中文注释：包一层才能让 invalidation 剥掉 data；裸 AppData 没有可剥离字段。
      return { message: '设置已保存', data, memorySettingsChanged }
    },
  }

  return {
    ...accessCommands,
    ...appCommands,
    ...appConfigCommands,
  }
}

function emptyGlobalSearch(parsed) {
  return {
    query: parsed.query,
    total: 0,
    syntax: globalSearchSyntaxPayload(parsed),
    groups: globalSearchGroups({
      material: [],
      quote: [],
      history: [],
      import: [],
      tag: [],
    }),
  }
}

async function loadGlobalSearchResults(withReadConn, parsed, limit, historyLikePattern, signal) {
  const candidateLimit = Math.min(500, Math.max(120, limit * 32))
  const materialRows = await rankGlobalSearchRows(
    await loadSearchRowsWithFallback(
      (withText) => withReadConn((conn) => loadMaterialSearchRows(conn, parsed, candidateLimit, withText, historyLikePattern)),
      limit,
    ),
    parsed,
    (row) => [row.title, row.value, row.tags_json, row.note, row.item_type, row.group_name].join(' '),
    limit,
    signal,
  )
  const quoteRows = await rankGlobalSearchRows(
    await loadSearchRowsWithFallback(
      (withText) => withReadConn((conn) => loadQuoteSearchRows(conn, parsed, candidateLimit, withText, historyLikePattern)),
      limit,
    ),
    parsed,
    (row) => [row.value, row.tags_json, row.group_name].join(' '),
    limit,
    signal,
  )
  const historyRows = await rankGlobalSearchRows(
    await loadSearchRowsWithFallback(
      (withText) => withReadConn((conn) => loadHistorySearchRows(conn, parsed, candidateLimit, withText, historyLikePattern)),
      limit,
    ),
    parsed,
    (row) => [row.result_name, row.source_label, row.result, row.rule_snapshot].join(' '),
    limit,
    signal,
  )
  const importRows = await rankGlobalSearchRows(
    await loadSearchRowsWithFallback(
      (withText) => withReadConn((conn) => loadImportSearchRows(conn, parsed, candidateLimit, withText, historyLikePattern)),
      limit,
    ),
    parsed,
    (row) => [row.id, row.session_key, row.status, row.source_file_name, row.group_name, row.match_text].join(' '),
    limit,
    signal,
  )
  const tagRows = await rankGlobalSearchRows(
    await loadSearchRowsWithFallback(
      (withText) => withReadConn((conn) => loadTagSearchRows(conn, parsed, candidateLimit, withText, historyLikePattern)),
      limit,
    ),
    parsed,
    (row) => [row.name, row.group_name].join(' '),
    limit,
    signal,
  )

  const groups = globalSearchGroups({
    material: materialRows.map((row) => globalSearchItem({
      kind: 'material',
      id: row.id,
      groupId: row.group_id,
      title: row.title || previewText(row.value, 48) || '未命名素材',
      subtitle: `${row.group_name ?? '素材库'} · ${row.item_type ?? '素材'}`,
      snippet: previewText(row.value, 140),
      sourceLabel: row.group_name ?? '素材库',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    quote: quoteRows.map((row) => globalSearchItem({
      kind: 'quote',
      id: row.id,
      groupId: row.group_id,
      title: previewText(row.value, 64) || '语录',
      subtitle: row.group_name ?? '语录库',
      snippet: previewText(row.value, 140),
      sourceLabel: row.group_name ?? '语录库',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    history: historyRows.map((row) => globalSearchItem({
      kind: 'history',
      id: row.id,
      groupId: row.group_id,
      title: row.result_name || row.source_label || '生成历史',
      subtitle: row.source_label ?? '历史',
      snippet: previewText(row.result, 140),
      sourceLabel: row.source_label ?? '历史',
      createdAt: row.created_at,
      updatedAt: row.created_at,
    })),
    import: importRows.map((row) => globalSearchItem({
      kind: 'import',
      id: row.id,
      groupId: row.target_group_id,
      title: row.source_file_name || row.session_key || `导入任务 #${row.id}`,
      subtitle: `${row.status ?? '任务'}${row.group_name ? ` · ${row.group_name}` : ''}`,
      snippet: row.session_key,
      sourceLabel: row.group_name || '导入任务',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    tag: tagRows.map((row) => globalSearchItem({
      kind: 'tag',
      id: row.id,
      groupId: null,
      title: `#${row.name}`,
      subtitle: row.group_name || '标签',
      snippet: `引用 ${Number(row.total_count ?? 0)} 次`,
      sourceLabel: row.group_name || '标签中心',
      createdAt: null,
      updatedAt: row.updated_at,
    })),
  })

  return {
    query: parsed.query,
    total: groups.reduce((sum, group) => sum + group.count, 0),
    syntax: globalSearchSyntaxPayload(parsed),
    groups,
  }
}

async function loadSearchRowsWithFallback(loader, sufficientCount) {
  const indexedRows = await loader(true)
  // 中文注释：索引已给出足够候选时不再扫描通用字段；仅结果不足时保留兼容回退。
  if (indexedRows.length >= sufficientCount) return indexedRows
  return mergeGlobalSearchRows(indexedRows, await loader(false))
}

async function loadMaterialSearchRows(conn, parsed, limit, withText, historyLikePattern) {
  if (!globalSearchKindAllowed(parsed, 'material')) return []
  const conditions = ['mi.deleted_at IS NULL', materialLeafGroupSql('mg')]
  const params = []
  const typeFilter = globalSearchMaterialTypeFilter(parsed)
  if (typeFilter) {
    conditions.push('LOWER(mi.item_type) = ?')
    params.push(typeFilter)
  }
  addGlobalSearchWeightFilter(conditions, params, 'mi.weight', parsed)
  addGlobalSearchTagFilters(conditions, params, 'mi.tags_json', parsed, historyLikePattern)
  const textCondition = withText
    ? globalSearchTextCondition(
      [
        "COALESCE(mi.title, '')",
        'mi.value',
        "COALESCE(mi.tags_json, '')",
        "COALESCE(mi.note, '')",
        'mg.name',
      ],
      conn.driver === 'sqlite'
        ? { table: 'material_items_fts', rowId: 'mi.id' }
        : 'title, value, tags_json, note',
      parsed.terms,
      historyLikePattern,
    )
    : null
  if (textCondition) {
    conditions.push(textCondition.sql)
    params.push(...textCondition.params)
  }
  const [rows] = await conn.query(
    `SELECT
       mi.id,
       mi.group_id,
       COALESCE(mi.title, '') AS title,
       mi.value,
       mi.item_type,
       mi.weight,
       COALESCE(mi.tags_json, '') AS tags_json,
       COALESCE(mi.note, '') AS note,
       mg.name AS group_name,
       DATE_FORMAT(mi.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(mi.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM material_items mi
     INNER JOIN material_groups mg ON mg.id = mi.group_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY mi.updated_at DESC, mi.id DESC
     LIMIT ${limit}`,
    params,
  )
  return rows
}

async function loadQuoteSearchRows(conn, parsed, limit, withText, historyLikePattern) {
  if (!globalSearchKindAllowed(parsed, 'quote')) return []
  const conditions = ['qi.deleted_at IS NULL', 'qg.deleted_at IS NULL']
  const params = []
  addGlobalSearchWeightFilter(conditions, params, 'qi.weight', parsed)
  addGlobalSearchTagFilters(conditions, params, 'qi.tags_json', parsed, historyLikePattern)
  const textCondition = withText
    ? globalSearchTextCondition(
      ['qi.value', "COALESCE(qi.tags_json, '')", 'qg.name'],
      conn.driver === 'sqlite'
        ? { table: 'quote_items_fts', rowId: 'qi.id' }
        : 'value, tags_json',
      parsed.terms,
      historyLikePattern,
    )
    : null
  if (textCondition) {
    conditions.push(textCondition.sql)
    params.push(...textCondition.params)
  }
  const [rows] = await conn.query(
    `SELECT
       qi.id,
       qi.group_id,
       qi.value,
       qi.weight,
       COALESCE(qi.tags_json, '') AS tags_json,
       qg.name AS group_name,
       DATE_FORMAT(qi.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(qi.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM quote_items qi
     INNER JOIN quote_groups qg ON qg.id = qi.group_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY qi.updated_at DESC, qi.id DESC
     LIMIT ${limit}`,
    params,
  )
  return rows
}

async function loadHistorySearchRows(conn, parsed, limit, withText, historyLikePattern) {
  if (!globalSearchKindAllowed(parsed, 'history')) return []
  const conditions = ['h.deleted_at IS NULL']
  const params = []
  const textCondition = withText
    ? globalSearchTextCondition(
      [
        "COALESCE(h.result_name, '')",
        "COALESCE(h.source_label, g.name, '')",
        'h.result',
        "COALESCE(h.rule_snapshot, '')",
      ],
      conn.driver === 'sqlite'
        ? { table: 'generation_history_fts', rowId: 'h.id' }
        : 'result_name, source_label, result, rule_snapshot',
      parsed.terms,
      historyLikePattern,
    )
    : null
  if (textCondition) {
    conditions.push(textCondition.sql)
    params.push(...textCondition.params)
  }
  const [rows] = await conn.query(
    `SELECT
       h.id,
       h.group_id,
       COALESCE(h.result_name, '') AS result_name,
       COALESCE(h.source_label, g.name, '历史记录') AS source_label,
       h.result,
       COALESCE(h.rule_snapshot, '') AS rule_snapshot,
       DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
     FROM generation_history h
     LEFT JOIN material_groups g ON g.id = h.group_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY h.created_at DESC, h.id DESC
     LIMIT ${limit}`,
    params,
  )
  return rows
}

async function loadImportSearchRows(conn, parsed, limit, withText, historyLikePattern) {
  if (!globalSearchKindAllowed(parsed, 'import')) return []
  const conditions = ['s.deleted_at IS NULL']
  const params = []
  if (withText && parsed.terms.length) {
    const termClauses = []
    for (const term of parsed.terms) {
      const keyword = historyLikePattern(term)
      termClauses.push(`(
        CAST(s.id AS CHAR) LIKE ? ESCAPE '\\\\'
        OR LOWER(s.session_key) LIKE ? ESCAPE '\\\\'
        OR LOWER(s.status) LIKE ? ESCAPE '\\\\'
        OR LOWER(COALESCE(s.source_file_name, '')) LIKE ? ESCAPE '\\\\'
        OR LOWER(COALESCE(s.source_file_hash, '')) LIKE ? ESCAPE '\\\\'
        OR LOWER(COALESCE(g.name, '')) LIKE ? ESCAPE '\\\\'
        OR EXISTS (
          SELECT 1 FROM import_items ii
          WHERE ii.session_id = s.id
            AND (
              LOWER(ii.client_item_id) LIKE ? ESCAPE '\\\\'
              OR LOWER(ii.status) LIKE ? ESCAPE '\\\\'
              OR LOWER(COALESCE(ii.title, '')) LIKE ? ESCAPE '\\\\'
              OR LOWER(COALESCE(ii.text_content, ii.text_preview, '')) LIKE ? ESCAPE '\\\\'
              OR LOWER(COALESCE(ii.source_meta_json, '')) LIKE ? ESCAPE '\\\\'
            )
        )
      )`)
      params.push(keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword, keyword)
    }
    conditions.push(termClauses.join(' AND '))
  }
  const [rows] = await conn.query(
    `SELECT
       s.id,
       s.target_group_id,
       s.session_key,
       s.status,
       COALESCE(s.source_file_name, '') AS source_file_name,
       COALESCE(g.name, '') AS group_name,
       COALESCE((
         SELECT CONCAT_WS(' ', ii.client_item_id, ii.status, ii.title, ii.text_preview, ii.source_meta_json)
         FROM import_items ii
         WHERE ii.session_id = s.id
         ORDER BY ii.id ASC
         LIMIT 1
       ), '') AS match_text,
       DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
       DATE_FORMAT(s.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM import_sessions s
     LEFT JOIN material_groups g ON g.id = s.target_group_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY s.updated_at DESC, s.id DESC
     LIMIT ${limit}`,
    params,
  )
  // SQL 已验证每个词可命中任意导入条目；首条预览不代表整个批次，不能再次据此过滤。
  return rows.map((row) => ({ ...row, searchTermsMatched: withText && parsed.terms.length > 0 }))
}

async function loadTagSearchRows(conn, parsed, limit, withText, historyLikePattern) {
  if (!globalSearchKindAllowed(parsed, 'tag')) return []
  const conditions = []
  const params = []
  for (const tag of parsed.tags) {
    const keyword = historyLikePattern(tag)
    conditions.push("(LOWER(t.name) LIKE ? ESCAPE '\\\\' OR LOWER(COALESCE(t.group_name, '')) LIKE ? ESCAPE '\\\\')")
    params.push(keyword, keyword)
  }
  const textCondition = withText
    ? globalSearchTextCondition(['t.name', "COALESCE(t.group_name, '')"], null, parsed.terms, historyLikePattern)
    : null
  if (textCondition) {
    conditions.push(textCondition.sql)
    params.push(...textCondition.params)
  }
  const [rows] = await conn.query(
    `SELECT
       t.id,
       t.name,
       t.group_name,
       t.color,
       COUNT(it.item_id) AS total_count,
       DATE_FORMAT(t.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
     FROM tags t
     LEFT JOIN item_tags it ON it.tag_id = t.id
     ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
     GROUP BY t.id, t.name, t.group_name, t.color, t.updated_at
     ORDER BY total_count DESC, t.name ASC
     LIMIT ${limit}`,
    params,
  )
  return rows
}

const GLOBAL_SEARCH_KINDS = ['material', 'quote', 'history', 'import', 'tag']
const GLOBAL_SEARCH_KIND_ALIASES = new Map([
  ['material', 'material'],
  ['materials', 'material'],
  ['素材', 'material'],
  ['素材库', 'material'],
  ['quote', 'quote'],
  ['quotes', 'quote'],
  ['语录', 'quote'],
  ['语录库', 'quote'],
  ['history', 'history'],
  ['历史', 'history'],
  ['import', 'import'],
  ['imports', 'import'],
  ['导入', 'import'],
  ['导入任务', 'import'],
  ['tag', 'tag'],
  ['tags', 'tag'],
  ['标签', 'tag'],
])
const GLOBAL_SEARCH_MATERIAL_TYPES = new Set(['text', 'image', 'gallery', 'mixed'])

function parseGlobalSearchQuery(value) {
  const query = `${value ?? ''}`.trim().slice(0, 160)
  const parsed = {
    query,
    terms: [],
    tags: [],
    kinds: [],
    typeFilter: null,
    weight: null,
  }
  for (const token of tokenizeGlobalSearchQuery(query)) {
    const normalized = normalizeGlobalSearchToken(token)
    if (!normalized) continue
    const tagMatch = normalized.match(/^(?:tag|标签):(.+)$/i)
    if (tagMatch?.[1]) {
      parsed.tags.push(tagMatch[1].replace(/^#/, '').trim())
      continue
    }
    const typeMatch = normalized.match(/^(?:type|类型):(.+)$/i)
    if (typeMatch?.[1]) {
      parsed.typeFilter = typeMatch[1].replace(/^#/, '').trim()
      continue
    }
    const kindMatch = normalized.match(/^(?:kind|module|模块):(.+)$/i)
    if (kindMatch?.[1]) {
      const kind = GLOBAL_SEARCH_KIND_ALIASES.get(kindMatch[1].trim())
      if (kind && !parsed.kinds.includes(kind)) parsed.kinds.push(kind)
      continue
    }
    const weightMatch = normalized.match(/^weight:?(>=|<=|>|<|=)(-?\d+(?:\.\d+)?)$/i)
    if (weightMatch) {
      parsed.weight = { operator: weightMatch[1], value: Number(weightMatch[2]) }
      continue
    }
    parsed.terms.push(normalized.replace(/^#/, ''))
  }
  parsed.terms = [...new Set(parsed.terms.filter(Boolean))]
  parsed.tags = [...new Set(parsed.tags.filter(Boolean))]
  return parsed
}

function tokenizeGlobalSearchQuery(query) {
  const tokens = []
  let current = ''
  let quote = ''
  for (const char of query) {
    if ((char === '"' || char === "'") && !quote) {
      quote = char
      continue
    }
    if (quote && char === quote) {
      quote = ''
      if (current.trim()) tokens.push(current.trim())
      current = ''
      continue
    }
    if (!quote && /\s/.test(char)) {
      if (current.trim()) tokens.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  if (current.trim()) tokens.push(current.trim())
  return tokens
}

function normalizeGlobalSearchToken(token) {
  return `${token ?? ''}`.trim().toLowerCase().replace(/\s+/g, ' ')
}

function globalSearchSyntaxPayload(parsed) {
  return {
    terms: parsed.terms,
    tags: parsed.tags,
    kinds: parsed.kinds,
    typeFilter: parsed.typeFilter,
    weight: parsed.weight,
  }
}

function globalSearchKindAllowed(parsed, kind) {
  if (parsed.kinds.length && !parsed.kinds.includes(kind)) return false
  const typeKind = parsed.typeFilter ? GLOBAL_SEARCH_KIND_ALIASES.get(parsed.typeFilter) : null
  if (typeKind && typeKind !== kind) return false
  if (parsed.weight && kind !== 'material' && kind !== 'quote') return false
  if (parsed.tags.length && kind !== 'material' && kind !== 'quote' && kind !== 'tag') return false
  if (globalSearchMaterialTypeFilter(parsed) && kind !== 'material') return false
  return GLOBAL_SEARCH_KINDS.includes(kind)
}

function globalSearchMaterialTypeFilter(parsed) {
  if (!parsed.typeFilter || GLOBAL_SEARCH_KIND_ALIASES.has(parsed.typeFilter)) return ''
  return GLOBAL_SEARCH_MATERIAL_TYPES.has(parsed.typeFilter) ? parsed.typeFilter : parsed.typeFilter.slice(0, 40)
}

function addGlobalSearchWeightFilter(conditions, params, column, parsed) {
  if (!parsed.weight || !Number.isFinite(parsed.weight.value)) return
  conditions.push(`${column} ${parsed.weight.operator} ?`)
  params.push(parsed.weight.value)
}

function addGlobalSearchTagFilters(conditions, params, column, parsed, historyLikePattern) {
  for (const tag of parsed.tags) {
    conditions.push(`LOWER(COALESCE(${column}, '')) LIKE ? ESCAPE '\\\\'`)
    params.push(historyLikePattern(tag))
  }
}

function globalSearchTextCondition(columns, fulltextColumns, terms, historyLikePattern) {
  if (!terms.length) return null
  if (fulltextColumns && typeof fulltextColumns === 'object') {
    const query = terms.map(globalSearchFtsToken).filter(Boolean).join(' AND ')
    if (query) {
      return {
        sql: `${fulltextColumns.rowId} IN (SELECT rowid FROM ${fulltextColumns.table} WHERE ${fulltextColumns.table} MATCH ?)`,
        params: [query],
      }
    }
    fulltextColumns = null
  }
  const params = []
  const clauses = terms.map((term) => {
    const keyword = historyLikePattern(term)
    const booleanQuery = fulltextColumns ? globalSearchBooleanQuery(term) : ''
    if (booleanQuery) {
      params.push(booleanQuery)
      return `MATCH(${fulltextColumns}) AGAINST (? IN BOOLEAN MODE)`
    }
    const pieces = columns.map((column) => `LOWER(${column}) LIKE ? ESCAPE '\\\\'`)
    params.push(...columns.map(() => keyword))
    return `(${pieces.join(' OR ')})`
  })
  return { sql: `(${clauses.join(' AND ')})`, params }
}

function globalSearchFtsToken(term) {
  const value = normalizeGlobalSearchToken(term).replace(/["*:^(){}\u005b\u005d]+/g, ' ').trim()
  if ([...value].length < 3) return ''
  return `"${value.replaceAll('"', '""')}"`
}

function globalSearchBooleanQuery(term) {
  const value = normalizeGlobalSearchToken(term).replace(/[^\p{L}\p{N}_]+/gu, '')
  if (value.length < 2) return ''
  return `+${value}*`
}

function mergeGlobalSearchRows(...rowGroups) {
  const seen = new Set()
  const rows = []
  for (const group of rowGroups) {
    for (const row of group) {
      const key = String(row.id)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push(row)
    }
  }
  return rows
}

async function rankGlobalSearchRows(rows, parsed, textForRow, limit, signal) {
  signal?.throwIfAborted()
  const texts = rows.map(textForRow)
  const matched = rows.map((row) => Boolean(row.searchTermsMatched))
  const size = texts.reduce((sum, text) => sum + text.length, 0)
  const indices = size > 64 * 1024
    ? await runDocumentTask({ operation: 'lexical-ranking', texts, terms: parsed.terms, matched, limit }, { signal })
    : rankSearchTexts(texts, parsed.terms, matched, limit)
  signal?.throwIfAborted()
  return indices.map((index) => rows[index])
}

function globalSearchGroups(resultsByKind) {
  return [
    { kind: 'material', label: '素材', items: resultsByKind.material },
    { kind: 'quote', label: '语录', items: resultsByKind.quote },
    { kind: 'history', label: '历史', items: resultsByKind.history },
    { kind: 'import', label: '导入任务', items: resultsByKind.import },
    { kind: 'tag', label: '标签', items: resultsByKind.tag },
  ].map((group) => ({
    ...group,
    count: group.items.length,
  }))
}

function globalSearchItem({ kind, id, groupId, title, subtitle, snippet, sourceLabel, createdAt, updatedAt }) {
  return {
    id: `${kind}:${Number(id)}`,
    kind,
    title: `${title ?? ''}`.trim(),
    subtitle: `${subtitle ?? ''}`.trim(),
    snippet: `${snippet ?? ''}`.trim(),
    sourceLabel: `${sourceLabel ?? ''}`.trim(),
    targetId: Number(id),
    groupId: groupId === null || groupId === undefined ? null : Number(groupId),
    createdAt: createdAt ?? null,
    updatedAt: updatedAt ?? null,
  }
}

function previewText(value, maxLength) {
  const text = `${value ?? ''}`.replace(/\s+/g, ' ').trim()
  if (text.length <= maxLength) return text
  return `${text.slice(0, Math.max(1, maxLength - 1))}…`
}

const CONFIG_TEMPLATE_TYPES = new Set(['scene', 'random', 'display', 'import', 'learning'])

function normalizeConfigTemplateType(value) {
  const type = `${value ?? ''}`.trim()
  if (!CONFIG_TEMPLATE_TYPES.has(type)) throw new Error('模板类型不支持')
  return type
}

function normalizeConfigTemplateName(value) {
  const name = `${value ?? ''}`.trim().replace(/\s+/g, ' ').slice(0, 120)
  if (!name) throw new Error('模板名称不能为空')
  return name
}

function normalizeConfigTemplateDescription(value) {
  const description = `${value ?? ''}`.trim().slice(0, 500)
  return description || null
}

function normalizeConfigTemplateGroupId(value) {
  if (value === null || value === undefined || value === '') return null
  const id = Number(value)
  if (!Number.isFinite(id) || id <= 0) return null
  return Math.floor(id)
}

function normalizeConfigTemplateConfig(templateType, value, normalizeGroupDisplayConfig) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  if (templateType === 'display') return normalizeGroupDisplayConfig(source)
  return JSON.parse(JSON.stringify(source))
}

async function loadConfigTemplates(conn, parseJsonObject) {
  const [rows] = await conn.query(`
    SELECT
      id,
      template_type,
      name,
      description,
      config_json,
      source_group_id,
      DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
      DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
    FROM config_templates
    ORDER BY FIELD(template_type, 'scene', 'random', 'display', 'import', 'learning'), updated_at DESC, id DESC
  `)
  return rows.map((row) => configTemplateFromRow(row, parseJsonObject))
}

function configTemplateFromRow(row, parseJsonObject) {
  return {
    id: Number(row.id),
    templateType: normalizeConfigTemplateType(row.template_type),
    name: `${row.name ?? ''}`,
    description: row.description ?? null,
    config: parseJsonObject(row.config_json) ?? {},
    sourceGroupId: row.source_group_id === null || row.source_group_id === undefined
      ? null
      : Number(row.source_group_id),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  }
}

async function configTemplateMutation(conn, parseJsonObject, message) {
  return {
    message,
    templates: await loadConfigTemplates(conn, parseJsonObject),
  }
}

async function nextConfigTemplateCopyName(conn, templateType, sourceName) {
  const baseName = `${sourceName ?? '配置模板'}`.replace(/\s+副本(?:\s+\d+)?$/, '').slice(0, 100) || '配置模板'
  for (let index = 1; index <= 100; index += 1) {
    const name = index === 1 ? `${baseName} 副本` : `${baseName} 副本 ${index}`
    const [rows] = await conn.execute(
      'SELECT id FROM config_templates WHERE template_type = ? AND name = ? LIMIT 1',
      [templateType, name],
    )
    if (!rows.length) return name
  }
  return `${baseName} 副本 ${Date.now()}`
}