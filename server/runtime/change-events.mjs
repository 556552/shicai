import { randomUUID } from 'node:crypto'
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
    resourceNames.add('quotes')
  }
  if (/^(?:adjust_memory_weights|batch_handle_memory_leeches)$/.test(name)) {
    resourceNames.add('materials')
  }
  if (/^(?:commit_import_session|rollback_import_session)$/.test(name)) {
    resourceNames.add('materials')
  }
  if (/^(?:clear_history|delete_history|save_generation_history)$/.test(name)) {
    resourceNames.add('memory')
    resourceNames.add('random-stats')
  }
  if (name === 'record_display_observation') resourceNames.add('analytics')
  if (/^(?:save_access_mode|save_app_settings)$/.test(name)) resourceNames.add('settings')
  if (name === 'save_app_settings') resourceNames.add('memory')
  if (name === 'register_web_push_subscription') resourceNames.add('automation')

  // 素材和语录写入会同步标签索引；素材变化还会改变智能集合计数。
  if (resourceNames.has('materials')) {
    resourceNames.add('smart-views')
    resourceNames.add('tags')
  }
  if (resourceNames.has('quotes')) resourceNames.add('tags')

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
  const onPublish = typeof options.onPublish === 'function' ? options.onPublish : null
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
    onPublish?.(changedResources)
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
