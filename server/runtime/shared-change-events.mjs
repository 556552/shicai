function positiveInteger(value) {
  const number = Math.floor(Number(value))
  return Number.isSafeInteger(number) && number > 0 ? number : 0
}

function parseResources(value) {
  try {
    const resources = JSON.parse(`${value ?? ''}`)
    return Array.isArray(resources) ? resources : []
  } catch {
    return []
  }
}

export function createSharedChangeEventStore(options) {
  const instanceId = `${options.instanceId ?? ''}`.slice(0, 80)
  const pollMs = Math.max(250, Number(options.pollMs) || 750)
  const idleMaxPollMs = Math.max(pollMs, Number(options.idleMaxPollMs) || 5000)
  const retentionDays = Math.max(1, Number(options.retentionDays) || 7)
  const withConnection = options.withConnection
  const onEvent = options.onEvent
  let closed = false
  let initialized = false
  let suspended = false
  let generation = 0
  let lastEventId = 0
  let pollTimer = null
  const pendingEvents = []
  const maxPendingEvents = Math.max(20, Number(options.maxPendingEvents) || 1000)
  const configuredWriteRetryMs = Number(options.writeRetryMs)
  const writeRetryMs = Number.isFinite(configuredWriteRetryMs) && configuredWriteRetryMs > 0
    ? Math.max(1, configuredWriteRetryMs)
    : Math.max(250, Math.min(5000, pollMs))
  let writeQueue = null
  let writeRetryTimer = null
  let persistedCount = 0
  let idleDelay = pollMs

  async function initialize() {
    if (initialized) return
    const revision = generation
    const [rows] = await (options.withReadConnection ?? withConnection)((conn) => conn.query(
      'SELECT COALESCE(MAX(id), 0) AS max_id FROM resource_change_events',
    ))
    if (revision !== generation || suspended || closed) return
    lastEventId = positiveInteger(rows[0]?.max_id)
    initialized = true
  }

  function schedulePoll(delay = pollMs) {
    if (closed || suspended || pollTimer) return
    pollTimer = setTimeout(() => {
      pollTimer = null
      void poll()
    }, delay)
    pollTimer.unref?.()
  }

  async function poll() {
    if (closed || suspended) return
    const revision = generation
    try {
      await initialize()
      if (revision !== generation || suspended || closed) return
      const [rows] = await (options.withReadConnection ?? withConnection)((conn) => conn.execute(
        `SELECT id, instance_id, command_name, resources_json, source_client_id
         FROM resource_change_events
         WHERE id > ?
         ORDER BY id ASC
         LIMIT 200`,
        [lastEventId],
      ))
      if (revision !== generation || suspended || closed) return
      for (const row of rows) {
        lastEventId = Math.max(lastEventId, positiveInteger(row.id))
        if (`${row.instance_id}` === instanceId) continue
        const resources = parseResources(row.resources_json)
        if (!resources.length) continue
        onEvent({
          command: `${row.command_name ?? ''}`,
          resources,
          sourceClientId: `${row.source_client_id ?? ''}`,
        })
      }
      idleDelay = rows.length ? pollMs : Math.min(idleMaxPollMs, Math.max(pollMs, idleDelay * 2))
      schedulePoll(rows.length >= 200 ? 0 : idleDelay)
    } catch {
      // 数据库尚未配置或短暂不可用时保持本实例事件可用，并在下一轮自动恢复共享传播。
      schedulePoll(Math.min(60_000, pollMs * 4))
    }
  }

  function persist(event) {
    if (closed || suspended) return Promise.resolve()
    const normalizedEvent = {
      command: `${event.command ?? ''}`.slice(0, 100),
      resources: Array.isArray(event.resources) ? event.resources : [],
      sourceClientId: `${event.sourceClientId ?? ''}`.slice(0, 80),
    }
    if (pendingEvents.length >= maxPendingEvents) {
      // 队列饱和时把失效范围合并到尾项，避免丢失一致性同时保持内存有界。
      const tail = pendingEvents[pendingEvents.length - 1]
      const resources = new Map((tail.resources ?? []).map((resource) => [JSON.stringify(resource), resource]))
      for (const resource of normalizedEvent.resources) resources.set(JSON.stringify(resource), resource)
      tail.command = 'coalesced_invalidation'
      tail.resources = [...resources.values()]
      tail.sourceClientId = ''
    } else {
      pendingEvents.push(normalizedEvent)
    }
    return startWriteDrain()
  }

  function startWriteDrain(background = false) {
    if (!writeQueue) {
      writeQueue = drainWrites()
      if (background) void writeQueue.catch(() => undefined)
    }
    return writeQueue
  }

  function scheduleWriteRetry() {
    if (closed || suspended || writeRetryTimer) return
    writeRetryTimer = setTimeout(() => {
      writeRetryTimer = null
      if (pendingEvents.length) startWriteDrain(true)
    }, writeRetryMs)
    writeRetryTimer.unref?.()
  }

  async function drainWrites() {
    try {
      await initialize()
      while (!closed && !suspended && pendingEvents.length) {
        const event = pendingEvents[0]
        idleDelay = pollMs
        await withConnection((conn) => conn.execute(
          `INSERT INTO resource_change_events
             (instance_id, command_name, resources_json, source_client_id)
           VALUES (?, ?, ?, ?)`,
          [instanceId, event.command, JSON.stringify(event.resources), event.sourceClientId || null],
        ))
        pendingEvents.shift()
        persistedCount += 1
        if (persistedCount % 100 === 0) {
          await withConnection((conn) => conn.execute(
            `DELETE FROM resource_change_events
             WHERE created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)`,
            [retentionDays],
          ))
        }
      }
    } catch (error) {
      // 中文注释：失效事件不能因短暂数据库故障丢失，保留队首并有界重试。
      scheduleWriteRetry()
      throw error
    } finally {
      writeQueue = null
    }
  }

  return {
    async suspend() {
      // 换库前停止旧轮询并排空在途写入，游标和重试队列不得进入新库。
      suspended = true
      generation += 1
      if (pollTimer) clearTimeout(pollTimer)
      if (writeRetryTimer) clearTimeout(writeRetryTimer)
      pollTimer = null
      writeRetryTimer = null
      await writeQueue?.catch(() => undefined)
      pendingEvents.length = 0
      initialized = false
      lastEventId = 0
      return () => {
        suspended = false
        schedulePoll(0)
      }
    },
    close() {
      closed = true
      if (pollTimer) clearTimeout(pollTimer)
      if (writeRetryTimer) clearTimeout(writeRetryTimer)
      pollTimer = null
      writeRetryTimer = null
    },
    persist,
    async syncNow() {
      if (pollTimer) clearTimeout(pollTimer)
      pollTimer = null
      idleDelay = pollMs
      await poll()
    },
    start() {
      schedulePoll(0)
    },
  }
}
