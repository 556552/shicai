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
  let lastEventId = 0
  let pollTimer = null
  let writeQueue = Promise.resolve()
  let persistedCount = 0
  let idleDelay = pollMs

  async function initialize() {
    if (initialized) return
    const [rows] = await (options.withReadConnection ?? withConnection)((conn) => conn.query(
      'SELECT COALESCE(MAX(id), 0) AS max_id FROM resource_change_events',
    ))
    lastEventId = positiveInteger(rows[0]?.max_id)
    initialized = true
  }

  function schedulePoll(delay = pollMs) {
    if (closed || pollTimer) return
    pollTimer = setTimeout(() => {
      pollTimer = null
      void poll()
    }, delay)
    pollTimer.unref?.()
  }

  async function poll() {
    if (closed) return
    try {
      await initialize()
      const [rows] = await (options.withReadConnection ?? withConnection)((conn) => conn.execute(
        `SELECT id, instance_id, command_name, resources_json, source_client_id
         FROM resource_change_events
         WHERE id > ?
         ORDER BY id ASC
         LIMIT 200`,
        [lastEventId],
      ))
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
    if (closed) return Promise.resolve()
    writeQueue = writeQueue.catch(() => undefined).then(async () => {
      await initialize()
      idleDelay = pollMs
      await withConnection((conn) => conn.execute(
        `INSERT INTO resource_change_events
           (instance_id, command_name, resources_json, source_client_id)
         VALUES (?, ?, ?, ?)`,
        [
          instanceId,
          `${event.command ?? ''}`.slice(0, 100),
          JSON.stringify(event.resources ?? []),
          `${event.sourceClientId ?? ''}`.slice(0, 80) || null,
        ],
      ))
      persistedCount += 1
      if (persistedCount % 100 === 0) {
        await withConnection((conn) => conn.execute(
          `DELETE FROM resource_change_events
           WHERE created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)`,
          [retentionDays],
        ))
      }
    })
    return writeQueue
  }

  return {
    close() {
      closed = true
      if (pollTimer) clearTimeout(pollTimer)
      pollTimer = null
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
