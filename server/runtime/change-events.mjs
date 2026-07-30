import { randomUUID } from 'node:crypto'

const READ_COMMANDS = new Set([
  'access_status',
  'check_import_capacity',
  'export_diagnostic_bundle',
  'export_memory_reviews',
  'export_quote_group',
  'fetch_web_document',
  'generate_random_selection',
  'get_import_item_asset',
  'get_material_detail',
  'get_reading_workspace',
  'get_web_push_config',
  'graph_projection_status',
  'global_search',
  'list_auto_tag_rules',
  'list_background_assets',
  'list_import_sessions',
  'list_managed_backups',
  'list_material_relation_types',
  'list_smart_views',
  'load_access_audit',
  'load_analytics_report',
  'load_app_data',
  'load_automation_state',
  'load_config_templates',
  'load_data_diagnostics',
  'load_history',
  'load_history_detail',
  'load_history_page',
  'load_history_result',
  'load_import_session_detail',
  'load_items_for_groups',
  'load_material_graph',
  'load_material_page',
  'load_material_relations',
  'load_material_versions',
  'load_memory_card_candidates',
  'load_memory_card_detail',
  'load_memory_timeline',
  'load_feedback_state',
  'load_learning_overview',
  'load_learning_source',
  'load_open_capabilities',
  'load_object_versions',
  'load_operation_journal',
  'load_quote_page',
  'load_random_stats',
  'load_smart_view_items',
  'load_recycle_bin',
  'load_sync_conflict_snapshots',
  'load_tag_center',
  'load_tag_suggestions',
  'pick_background_asset',
  'pick_quote_spotlight',
  'preview_managed_backup',
  'preview_smart_view',
  'search_material_relation_targets',
  'find_material_relation_path',
  'test_connection',
  'test_open_webhook',
  'verify_access',
  'verify_managed_backup',
])

const FULL_INVALIDATION_COMMANDS = new Set([
  'initialize_database',
  'restore_backup',
  'restore_managed_backup',
  'restore_object_version',
  'restore_recycle_entry',
  'undo_operation',
])

const FULL_INVALIDATION_RESOURCES = [
  'access',
  'analytics',
  'automation',
  'backgrounds',
  'backups',
  'config-templates',
  'history',
  'imports',
  'materials',
  'memory',
  'learning',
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
]

const RESOURCE_RULES = [
  { pattern: /(?:material_relation|graph_projection)/, resources: ['material-graph'] },
  { pattern: /(?:automation)/, resources: ['automation'] },
  { pattern: /(?:background)/, resources: ['backgrounds'] },
  { pattern: /(?:config_template)/, resources: ['config-templates'] },
  { pattern: /(?:smart_view)/, resources: ['smart-views'] },
  { pattern: /(?:history)/, resources: ['history'] },
  { pattern: /(?:import)/, resources: ['imports'] },
  { pattern: /(?:memory)/, resources: ['memory'] },
  { pattern: /(?:learning)/, resources: ['learning'] },
  { pattern: /(?:feedback)/, resources: ['feedback'] },
  { pattern: /(?:reading)/, resources: ['reading'] },
  { pattern: /(?:web_push|notification)/, resources: ['notifications'] },
  { pattern: /(?:quote)/, resources: ['quotes'] },
  { pattern: /(?:random_stats)/, resources: ['random-stats'] },
  { pattern: /(?:tag)/, resources: ['tags'] },
  { pattern: /(?:item|group|material|bookmark)/, resources: ['materials'] },
  { pattern: /(?:access|open_capabilities|api_token)/, resources: ['access'] },
  { pattern: /(?:backup)/, resources: ['backups'] },
  { pattern: /(?:operation|recycle|media_consistency)/, resources: ['operations'] },
  { pattern: /(?:app_settings|preset|display_config)/, resources: ['settings'] },
]

function positiveId(value) {
  const id = Math.floor(Number(value))
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function affectedGroupIds(payload, result) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const ids = [
    source.groupId,
    source.targetGroupId,
    source.materialGroupId,
    source.defaultGroupId,
    result?.data?.activeGroupId,
  ].map(positiveId).filter(Boolean)
  if (Array.isArray(source.groupIds)) ids.push(...source.groupIds.map(positiveId).filter(Boolean))
  return [...new Set(ids)]
}

export function changeResourcesForCommand(command, payload = {}, result = undefined) {
  const name = `${command ?? ''}`
  if (!name || READ_COMMANDS.has(name) || /^(?:check|export|get|list|load|pick|preview|test|verify)_/.test(name)) return []
  const resourceNames = new Set(FULL_INVALIDATION_COMMANDS.has(name) ? FULL_INVALIDATION_RESOURCES : [])
  for (const rule of RESOURCE_RULES) {
    if (rule.pattern.test(name)) rule.resources.forEach((resource) => resourceNames.add(resource))
  }

  if (name === 'apply_config_template') {
    resourceNames.add('materials')
    resourceNames.add('settings')
  }
  if (/^(?:apply_auto_tag_rules|merge_tags|rename_tag|delete_tag|update_tag_meta)$/.test(name)) {
    resourceNames.add('materials')
  }
  if (/^(?:adjust_memory_weights|batch_handle_memory_leeches)$/.test(name)) {
    resourceNames.add('materials')
  }
  if (/^(?:commit_import_session|rollback_import_session)$/.test(name)) {
    resourceNames.add('materials')
  }
  if (name === 'save_generation_history') resourceNames.add('random-stats')
  if (name === 'record_display_observation') resourceNames.add('analytics')
  if (name === 'save_access_mode') resourceNames.add('settings')
  if (name === 'register_web_push_subscription') resourceNames.add('automation')

  // 未登记的新写命令至少失效运维视图，避免扩展命令静默绕过通知链路。
  if (!resourceNames.size) resourceNames.add('operations')
  resourceNames.add('analytics')
  const groupIds = affectedGroupIds(payload, result)
  return [...resourceNames].map((resource) => ({
    name: resource,
    ...(groupIds.length ? { scope: { groupIds } } : {}),
  }))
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
    changes.set(name, {
      name,
      ...((current?.scope?.groupIds?.length || groupIds.length)
        ? { scope: { groupIds: [...new Set([...(current?.scope?.groupIds ?? []), ...groupIds])] } }
        : {}),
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
  const instanceId = randomUUID()
  const versions = new Map()
  const clients = new Set()
  const history = []
  let eventId = 0

  const write = (client, frame) => {
    if (client.res.destroyed || client.res.writableEnded) {
      clients.delete(client)
      return false
    }
    try {
      // 中文注释：慢客户端直接重连并依赖版本快照补偿，避免单个连接无限占用服务端写缓冲。
      if (!client.res.write(frame)) {
        clients.delete(client)
        client.res.end()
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
    const frame = `: heartbeat ${Date.now()}\n\n`
    for (const client of clients) write(client, frame)
  }, heartbeatMs)
  heartbeatTimer.unref?.()

  function publish({ command = '', resources = [], sourceClientId = '' } = {}) {
    const normalized = normalizedResourceChanges(resources)
    if (!normalized.length) return null
    eventId += 1
    const changedResources = normalized.map((resource) => {
      const version = (versions.get(resource.name) ?? 0) + 1
      versions.set(resource.name, version)
      return { ...resource, version }
    })
    const event = {
      type: 'invalidate',
      eventId,
      occurredAt: new Date().toISOString(),
      command: `${command}`.slice(0, 100),
      sourceClientId: `${sourceClientId}`.slice(0, 80),
      resources: changedResources,
    }
    const frame = eventFrame('invalidate', event, eventId)
    history.push({ id: eventId, frame })
    if (history.length > replayLimit) history.splice(0, history.length - replayLimit)
    for (const client of clients) write(client, frame)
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
    write(client, eventFrame('snapshot', {
      type: 'snapshot',
      instanceId,
      eventId,
      versions: Object.fromEntries(versions),
      heartbeatMs,
    }))

    // 能覆盖的断线窗口直接按 Last-Event-ID 重放；超出窗口时快照版本会触发客户端兜底失效。
    const oldestId = history[0]?.id ?? eventId + 1
    if (lastEventId > 0 && lastEventId >= oldestId - 1 && lastEventId <= eventId) {
      history.filter((event) => event.id > lastEventId).forEach((event) => write(client, event.frame))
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
    publish,
    publishCommand,
    snapshot: () => ({
      instanceId,
      eventId,
      versions: Object.fromEntries(versions),
      clientCount: clients.size,
    }),
    subscribe,
  }
}
