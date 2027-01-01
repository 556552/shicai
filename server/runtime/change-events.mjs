import { randomUUID } from 'node:crypto'
import { readNumberEnv } from '../utils/numbers.mjs'
import { READ_COMMAND_NAMES } from '../../shared/commandMetadata.mjs'

const READ_COMMANDS = new Set(READ_COMMAND_NAMES)

const FULL_INVALIDATION_COMMANDS = new Set([
  'initialize_database',
  'restore_backup',
  'restore_managed_backup',
  'restore_object_version',
  'restore_recycle_entry',
  'undo_operation',
])

const FULL_INVALIDATION_RESOURCES = [
  'personal-knowledge',
  'competition',
  'reliable-random',
  'clipboard',
  'access',
  'action-counter',
  'analytics',
  'automation',
  'backgrounds',
  'backups',
  'config-templates',
  'history',
  'imports',
  'files',
  'materials',
  'memory',
  'learning',
  'local-automation',
  'feedback',
  'material-graph',
  'notifications',
  'operations',
  'quotes',
  'reading',
  'random-stats',
  'settings',
  'smart-views',
  'tags',
  'timer',
  'workflows',
]

// 中文注释：命令必须精确登记，禁止用子串推断资源。比如 stage 中包含 tag、import item
// 中包含 item，模糊匹配会把一次暂存误判为标签和素材变化，触发整套首屏数据重算。
const RESOURCE_COMMANDS = new Map(Object.entries({
  'personal-knowledge': ['save_personal_knowledge'],
  'reliable-random': ['create_reliable_random_session', 'draw_reliable_random', 'close_reliable_random_session'],
  competition: ['create_competition_run', 'advance_competition_round', 'compare_competition_run', 'delete_competition_run'],
  clipboard: ['save_clipboard_state', 'append_clipboard_captures', 'create_clipboard_collector_pairing', 'claim_clipboard_collector_pairing', 'revoke_clipboard_collector_device'],
  files: [
    'update_library_file_directories', 'upload_library_file', 'delete_library_file', 'restore_library_file', 'move_library_file',
    'clear_library_files', 'retry_library_file_preview', 'archive_library_file_resources',
    'library_file_preview_ready',
    'copy_group', 'merge_groups', 'archive_group', 'delete_group', 'rename_group',
  ],
  'action-counter': ['increment_action_counter', 'reset_action_counter', 'save_action_counter_config'],
  access: [
    'issue_api_token', 'revoke_access_sessions', 'save_access_mode', 'save_open_capabilities',
  ],
  analytics: [
    'clear_product_analytics', 'record_display_observation', 'record_product_event',
    'save_product_analytics_settings',
  ],
  automation: [
    'register_web_push_subscription', 'run_automation_task', 'save_automation_state', 'update_automation_task',
  ],
  backgrounds: ['delete_background_asset', 'update_background_asset', 'upload_background_asset'],
  backups: ['create_backup'],
  'config-templates': ['copy_config_template', 'delete_config_template', 'save_config_template'],
  feedback: [
    'append_feedback_events', 'clear_feedback_events', 'import_feedback_archive',
    'save_feedback_settings', 'sync_feedback_watch_actions',
  ],
  history: [
    'clear_history', 'delete_history', 'save_generation_history',
    'toggle_history_favorite',
  ],
  imports: [
    'cancel_import_session', 'cleanup_import_session_staging', 'cleanup_import_sessions',
    'commit_import_session', 'create_import_session', 'enqueue_import_session', 'pause_import_session',
    'retry_failed_import_items', 'retry_import_item', 'rollback_import_session',
    'stage_import_item_asset', 'update_import_items', 'update_import_session',
    'update_import_session_priority', 'upsert_import_items',
  ],
  learning: ['abandon_learning_session', 'advance_learning_session', 'start_learning_session'],
  // 中文注释：设备心跳也在列，它按分钟节流落库并改变设备在线态，必须让面板看到，
  // 否则会掉进未登记写命令的 operations 兜底，把运维视图误标为变化。
  'local-automation': [
    'agent_claim_local_automation_job', 'agent_heartbeat_local_automation_device',
    'agent_report_local_automation_job', 'approve_local_automation_plan',
    'cancel_local_automation_run', 'claim_local_automation_pairing',
    'create_local_automation_pairing', 'create_local_automation_plan',
    'create_local_automation_recipe', 'delete_local_automation_recipe',
    'revoke_local_automation_device', 'update_local_automation_recipe',
  ],
  'material-graph': [
    'delete_material_relation', 'delete_material_relation_type', 'rebuild_graph_projection',
    'save_material_relation', 'save_material_relation_type',
  ],
  // 目录容量与最近更新时间包含库文件、资源及持久化预览，文件变更须同步失效素材库目录。
  materials: [
    'update_library_file_directories', 'upload_library_file', 'delete_library_file', 'restore_library_file',
    'move_library_file', 'clear_library_files', 'retry_library_file_preview', 'archive_library_file_resources',
    'library_file_preview_ready',
    'add_complex_items', 'add_items', 'add_items_with_fields', 'adjust_memory_weights',
    'apply_auto_tag_rules', 'apply_config_template', 'archive_group', 'assign_groups_to_category',
    'batch_delete_items', 'batch_handle_memory_leeches', 'batch_replace_items',
    'batch_update_item_weights', 'batch_update_items', 'bookmark_save', 'clear_group_items',
    'commit_import_session', 'copy_group', 'create_group', 'create_material_category',
    'create_material_from_reading_annotation', 'delete_group', 'delete_item', 'delete_material_category',
    'delete_tag', 'merge_groups', 'merge_tags', 'move_items', 'move_items_to_new_group',
    'move_material_category', 'move_material_group', 'set_group_content_mode', 'rename_group', 'rename_material_category', 'rename_tag',
    'restore_material_version', 'rollback_import_session', 'save_group_display_config', 'install_workflow',
    'save_group_field_schema', 'update_complex_item', 'update_item', 'update_item_custom_fields',
    'update_item_meta', 'update_tag_meta', 'undo_workflow_install',
  ],
  memory: [
    'adjust_memory_weights', 'backfill_memory_plans', 'batch_handle_memory_leeches',
    'clear_history', 'create_memory_card_from_reading_annotation', 'delete_history',
    'rate_memory_review', 'resolve_memory_card_snapshot', 'save_app_settings',
    'save_generation_history', 'snooze_memory_reminders', 'sync_memory_cards',
    'undo_last_memory_review', 'update_memory_plan_note', 'update_memory_review_status',
  ],
  notifications: ['register_web_push_subscription', 'unregister_web_push_subscription'],
  operations: [
    'install_workflow', 'restore_material_version', 'run_media_consistency_check', 'snapshot_code_repository',
    'undo_workflow_install',
  ],
  quotes: [
    'add_quotes', 'apply_auto_tag_rules', 'create_quote_group', 'delete_quote', 'delete_quote_group',
    'delete_tag', 'merge_tags', 'rename_quote_group', 'rename_tag',
    'update_quote', 'update_tag_meta',
  ],
  'quote-usage': ['record_quote_click'],
  reading: [
    'create_material_from_reading_annotation', 'create_memory_card_from_reading_annotation',
    'delete_reading_annotation', 'generate_reading_insights', 'save_reading_annotation',
    'save_reading_progress',
  ],
  releases: ['check_for_updates', 'prepare_release_update', 'save_release_policy'],
  'random-stats': ['clear_history', 'clear_random_stats', 'delete_history', 'save_generation_history'],
  settings: [
    'apply_config_template', 'archive_group', 'delete_group', 'delete_preset', 'save_app_settings',
    'save_preset', 'save_quote_spotlight_preference', 'dismiss_workflow_launcher', 'install_workflow',
    'undo_workflow_install',
  ],
  'smart-views': [
    'add_complex_items', 'add_items', 'add_items_with_fields', 'adjust_memory_weights', 'apply_auto_tag_rules',
    'advance_learning_session', 'archive_group', 'backfill_memory_plans', 'batch_delete_items',
    'batch_replace_items', 'batch_update_item_weights',
    'batch_handle_memory_leeches', 'batch_update_items', 'bookmark_save', 'clear_group_items',
    'clear_history', 'clear_random_stats', 'commit_import_session', 'copy_group',
    'create_material_from_reading_annotation', 'delete_group', 'delete_item', 'delete_smart_view',
    'delete_tag', 'merge_groups', 'merge_tags', 'move_items', 'move_items_to_new_group', 'rate_memory_review',
    'rename_tag', 'resolve_memory_card_snapshot', 'restore_material_version', 'rollback_import_session',
    'save_generation_history', 'save_group_field_schema', 'save_reading_progress', 'save_smart_view',
    'start_learning_session', 'sync_memory_cards', 'undo_last_memory_review', 'update_complex_item',
    'update_item', 'update_item_custom_fields', 'update_item_meta', 'update_memory_review_status', 'update_tag_meta',
  ],
  tags: [
    'add_complex_items', 'add_items', 'add_items_with_fields', 'add_quotes', 'apply_auto_tag_rules',
    'batch_delete_items', 'batch_replace_items', 'batch_update_items', 'bookmark_save',
    'cleanup_unused_tags', 'clear_group_items', 'commit_import_session', 'copy_group',
    'create_material_from_reading_annotation', 'delete_group', 'delete_item', 'delete_quote',
    'delete_quote_group', 'delete_tag', 'merge_groups', 'merge_tags', 'move_items',
    'move_items_to_new_group', 'rename_tag', 'restore_material_version', 'rollback_import_session',
    'save_auto_tag_rule', 'delete_auto_tag_rule', 'update_complex_item', 'update_item',
    'update_item_custom_fields', 'update_item_meta', 'update_quote', 'update_tag_meta',
    'install_workflow', 'undo_workflow_install',
  ],
  timer: [
    'delete_timer_record', 'discard_timer', 'finish_timer', 'pause_timer', 'resume_timer',
    'save_timer_preferences', 'start_timer', 'update_timer_record',
  ],
  workflows: ['dismiss_workflow_launcher', 'install_workflow', 'undo_workflow_install'],
}))

const GROUP_ID_COMMANDS = new Set([
  'archive_group', 'clear_group_items', 'copy_group', 'delete_group', 'rename_group',
  'save_group_display_config', 'save_group_field_schema',
])

function positiveId(value) {
  const id = Math.floor(Number(value))
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function normalizedActionCounter(value) {
  if (!value || typeof value !== 'object') return null
  const scopeType = `${value.scopeType ?? ''}`
  const scopeKey = `${value.scopeKey ?? ''}`
  const clickCount = Math.floor(Number(value.clickCount))
  const configRevision = Math.floor(Number(value.configRevision))
  const counterEpoch = Math.floor(Number(value.counterEpoch))
  const actionWords = Array.isArray(value.actionWords)
    ? value.actionWords.map((word) => `${word}`.trim()).filter(Boolean).slice(0, 20)
    : []
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(scopeType) || !scopeKey || !actionWords.length) return null
  if (!Number.isSafeInteger(clickCount) || clickCount < 0) return null
  if (!Number.isSafeInteger(configRevision) || configRevision < 0) return null
  if (!Number.isSafeInteger(counterEpoch) || counterEpoch < 1) return null
  return {
    scopeType,
    scopeKey,
    ...(typeof value.name === 'string' ? { name: value.name.slice(0, 120) } : {}),
    note: `${value.note ?? ''}`.slice(0, 2_000),
    actionWords,
    effectPreset: value.effectPreset === 'float' ? 'float' : 'float',
    animationEnabled: value.animationEnabled !== false,
    hapticEnabled: Boolean(value.hapticEnabled),
    clickCount,
    lastClickedAtMs: value.lastClickedAtMs === null ? null : Math.max(0, Number(value.lastClickedAtMs) || 0),
    configRevision,
    counterEpoch,
    createdAtMs: value.createdAtMs === null ? null : Math.max(0, Number(value.createdAtMs) || 0),
    updatedAtMs: value.updatedAtMs === null ? null : Math.max(0, Number(value.updatedAtMs) || 0),
  }
}

function affectedGroupIds(command, payload, result) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const ids = [
    source.groupId,
    source.targetGroupId,
    source.materialGroupId,
    source.defaultGroupId,
    ...(GROUP_ID_COMMANDS.has(command) ? [source.id] : []),
    result?.data?.activeGroupId,
    result?.instance?.groupId,
  ].map(positiveId).filter(Boolean)
  if (Array.isArray(source.groupIds)) ids.push(...source.groupIds.map(positiveId).filter(Boolean))
  return [...new Set(ids)]
}

export function changeResourcesForCommand(command, payload = {}, result = undefined) {
  const name = `${command ?? ''}`
  if (!name) return []
  if (name === 'save_clipboard_state' && result?.conflict) return []
  const resourceNames = new Set(FULL_INVALIDATION_COMMANDS.has(name) ? FULL_INVALIDATION_RESOURCES : [])
  for (const [resource, commands] of RESOURCE_COMMANDS) {
    if (commands.includes(name)) resourceNames.add(resource)
  }

  if (!resourceNames.size && (READ_COMMANDS.has(name) || /^(?:export|get|list|load|pick|preview|test|verify)_/.test(name))) return []

  // 中文注释：打开库只改 defaultGroupId 时不要连坐 memory；未带标记时保持原登记，避免漏失效。
  if (name === 'save_app_settings' && result?.memorySettingsChanged === false) {
    resourceNames.delete('memory')
  }

  // 未登记的新写命令至少失效运维视图，避免扩展命令静默绕过通知链路。
  if (!resourceNames.size) resourceNames.add('operations')
  resourceNames.add('analytics')
  const groupIds = affectedGroupIds(name, payload, result)
  return [...resourceNames].map((resource) => ({
    name: resource,
    ...(groupIds.length ? { scope: { groupIds } } : {}),
    ...(resource === 'quote-usage' && positiveId(result?.id)
      ? {
          patch: {
            quoteClick: {
              id: positiveId(result.id),
              clickCount: Math.max(0, Math.floor(Number(result.clickCount) || 0)),
              lastClickedAt: typeof result.lastClickedAt === 'string' ? result.lastClickedAt : null,
            },
          },
        }
      : {}),
    ...(resource === 'action-counter' && normalizedActionCounter(result)
      ? { patch: { actionCounter: normalizedActionCounter(result) } }
      : {}),
  }))
}

function normalizedResourcePatch(name, patch) {
  if (!patch || typeof patch !== 'object') return null
  if (name === 'action-counter') {
    const actionCounter = normalizedActionCounter(patch.actionCounter)
    return actionCounter ? { actionCounter } : null
  }
  if (name !== 'quote-usage') return null
  const id = positiveId(patch.quoteClick?.id)
  const clickCount = Math.floor(Number(patch.quoteClick?.clickCount))
  if (!id || !Number.isSafeInteger(clickCount) || clickCount < 0) return null
  return {
    quoteClick: {
      id,
      clickCount,
      lastClickedAt: typeof patch.quoteClick.lastClickedAt === 'string' ? patch.quoteClick.lastClickedAt : null,
    },
  }
}

function normalizedResourceChanges(resources) {
  const changes = new Map()
  for (const resource of resources ?? []) {
    const name = `${typeof resource === 'string' ? resource : resource?.name ?? ''}`.trim()
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) continue
    const groupIds = Array.isArray(resource?.scope?.groupIds)
      ? [...new Set(resource.scope.groupIds.map(positiveId).filter(Boolean))]
      : []
    const current = changes.get(name)
    const patch = normalizedResourcePatch(name, resource?.patch)
    // 无 scope 表示整个资源失效；任何一个全量通知都不能被另一个局部范围收窄。
    const scoped = groupIds.length > 0 && (!current || current.scope?.groupIds?.length > 0)
    changes.set(name, {
      name,
      ...(scoped
        ? { scope: { groupIds: [...new Set([...(current?.scope?.groupIds ?? []), ...groupIds])] } }
        : {}),
      ...(patch ? { patch } : current?.patch ? { patch: current.patch } : {}),
    })
  }
  return [...changes.values()]
}

function eventFrame(eventName, data, id = null) {
  const lines = []
  if (id !== null) lines.push(`id: ${id}`)
  lines.push(`event: ${eventName}`)
  for (const line of JSON.stringify(data).split('\n')) lines.push(`data: ${line}`)
  return `${lines.join('\n')}\n\n`
}

function requestHeader(req, name) {
  const value = req.headers[name]
  return `${Array.isArray(value) ? value[0] : value ?? ''}`
}

export function requestChangeClientId(req) {
  const value = requestHeader(req, 'x-client-id')
  return /^[A-Za-z0-9._:-]{8,80}$/.test(value) ? value : ''
}

export function createChangeEventBroker(options = {}) {
  const heartbeatMs = Math.max(1000, Number(options.heartbeatMs) || 20_000)
  const replayLimit = Math.max(1, Number(options.replayLimit) || 200)
  const maxClients = Math.max(1, Number(options.maxClients) || 200)
  // 同时低于客户端 64KiB 单行限制与 HTTP 写入高水位；历史另按字节淘汰，版本快照负责补偿。
  const maxFrameBytes = Math.max(1024, Math.min(60 * 1024, Number(options.maxFrameBytes)
    || readNumberEnv('RTS_CHANGE_EVENTS_MAX_FRAME_BYTES', 8192, { integer: true, min: 1024, max: 60 * 1024 })))
  const maxReplayBytes = Math.max(maxFrameBytes, Math.min(64 * 1024 * 1024, Number(options.maxReplayBytes)
    || readNumberEnv('RTS_CHANGE_EVENTS_MAX_REPLAY_BYTES', 1024 * 1024, { integer: true, min: 1024, max: 64 * 1024 * 1024 })))
  const onPublish = typeof options.onPublish === 'function' ? options.onPublish : null
  const onPersist = typeof options.onPersist === 'function' ? options.onPersist : null
  const instanceId = randomUUID()
  const versions = new Map()
  const clients = new Set()
  const history = []
  let eventId = 0
  let historyBytes = 0

  const write = (client, frame) => {
    if (client.res.destroyed || client.res.writableEnded) {
      clients.delete(client)
      return false
    }
    try {
      // 中文注释：慢客户端直接销毁连接并依赖重连快照补偿；end() 仍会等待缓冲排空，留下失去计数的慢连接。
      if (!client.res.write(frame)) {
        clients.delete(client)
        client.res.destroy()
        return false
      }
      return true
    } catch {
      clients.delete(client)
      if (!client.res.destroyed) client.res.destroy()
      return false
    }
  }

  const heartbeatTimer = setInterval(() => {
    // 复用心跳核对版本，不递增事件号，也不写入重放队列。
    const frame = eventFrame('checkpoint', eventId)
    for (const client of clients) write(client, frame)
  }, heartbeatMs)
  heartbeatTimer.unref?.()

  function snapshotFrame(id, resourceVersions) {
    return eventFrame('snapshot', { type: 'snapshot', instanceId, eventId: id,
      versions: Object.fromEntries(resourceVersions), heartbeatMs })
  }

  function publish({ command = '', resources = [], sourceClientId = '' } = {}, persist = true) {
    let normalized = normalizedResourceChanges(resources)
    if (!normalized.length) return null
    const nextVersions = new Map(versions)
    let changedResources = normalized.map((resource) => {
      const version = (versions.get(resource.name) ?? 0) + 1
      nextVersions.set(resource.name, version)
      return { ...resource, version }
    })
    // 扩展资源名也不能无限累积；无法用完整快照恢复时明确失败，不裁剪业务失效范围。
    const snapshot = snapshotFrame(eventId + 1, nextVersions)
    if (Buffer.byteLength(snapshot) > maxFrameBytes) throw new Error('变更事件资源名称超过快照容量')
    const event = {
      type: 'invalidate',
      eventId: eventId + 1,
      occurredAt: new Date().toISOString(),
      command: `${command}`.slice(0, 100),
      sourceClientId: `${sourceClientId}`.slice(0, 80),
      resources: changedResources,
    }
    let frame = eventFrame('invalidate', event, event.eventId)
    if (Buffer.byteLength(frame) > maxFrameBytes) {
      // 过大的范围/补丁退化为同名资源完整刷新；不能截断 ID 或留下不完整补丁。
      normalized = normalized.map(({ name }) => ({ name }))
      changedResources = changedResources.map(({ name, version }) => ({ name, version }))
      event.resources = changedResources
      frame = eventFrame('invalidate', event, event.eventId)
    }
    if (Buffer.byteLength(frame) > maxFrameBytes) throw new Error('变更事件超过传输容量')
    eventId = event.eventId
    for (const [name, version] of nextVersions) versions.set(name, version)
    onPublish?.(changedResources)
    const bytes = Buffer.byteLength(frame)
    history.push({ id: eventId, frame, bytes })
    historyBytes += bytes
    while (history.length > replayLimit || historyBytes > maxReplayBytes) historyBytes -= history.shift().bytes
    for (const client of clients) write(client, frame)
    if (persist && onPersist) {
      void Promise.resolve(onPersist({
        command: event.command,
        resources: normalized,
        sourceClientId: event.sourceClientId,
      })).catch(() => undefined)
    }
    return event
  }

  function publishCommand(command, payload, result, req) {
    return publish({
      command,
      resources: changeResourcesForCommand(command, payload, result),
      sourceClientId: req ? requestChangeClientId(req) : '',
    })
  }

  function subscribe(req, res, { corsOrigin = '', securityHeaders = {} } = {}) {
    if (clients.size >= maxClients) return false
    const lastEventId = Math.max(0, Math.floor(Number(requestHeader(req, 'last-event-id')) || 0))
    res.writeHead(200, {
      ...securityHeaders,
      'content-type': 'text/event-stream;charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
      ...(corsOrigin ? { 'access-control-allow-origin': corsOrigin } : {}),
      ...(corsOrigin && corsOrigin !== '*' ? { 'access-control-allow-credentials': 'true' } : {}),
    })
    res.flushHeaders?.()
    req.socket?.setTimeout?.(0)
    const client = { res }
    clients.add(client)
    const close = () => clients.delete(client)
    req.once('close', close)
    res.once('close', close)
    const snapshot = snapshotFrame(eventId, versions)
    write(client, snapshot)

    // 快照已带当前完整版本；大窗口改用快照补偿，避免同步重放把健康读者也推过高水位。
    const oldestId = history[0]?.id ?? eventId + 1
    if (lastEventId > 0 && lastEventId >= oldestId - 1 && lastEventId <= eventId) {
      const replay = history.filter((event) => event.id > lastEventId)
      const bytes = replay.reduce((total, event) => total + event.bytes, Buffer.byteLength(snapshot))
      const availableBytes = Number(res.writableHighWaterMark) > 0 ? Math.max(0, res.writableHighWaterMark - 1) : maxFrameBytes
      if (bytes <= Math.min(maxFrameBytes, availableBytes)) for (const event of replay) write(client, event.frame)
    }
    return true
  }

  function close() {
    clearInterval(heartbeatTimer)
    for (const client of clients) {
      if (!client.res.destroyed && !client.res.writableEnded) client.res.end()
    }
    clients.clear()
  }

  return {
    close,
    instanceId,
    publishExternal: (event) => publish(event, false),
    publish,
    publishCommand,
    snapshot: () => ({
      instanceId,
      eventId,
      versions: Object.fromEntries(versions),
      clientCount: clients.size,
      replayBytes: historyBytes,
      replayCount: history.length,
    }),
    subscribe,
  }
}
