// 中文注释：只使用驱动公共 API 管理租约；超时等待者必须立即退出队列，不能留在驱动内部占位。
export function limitPoolAcquisition(pool, { connectionLimit, queueLimit, acquireTimeoutMs }) {
  const connect = pool.getConnection.bind(pool)
  const end = pool.end.bind(pool)
  const waiting = []
  const pending = new Set()
  let active = 0
  let closed = false
  let ending

  const finish = (request, error, connection) => {
    if (!request.pending) return
    request.pending = false
    clearTimeout(request.timer)
    pending.delete(request)
    if (error) request.reject(error)
    else request.resolve(connection)
  }
  const drain = () => {
    while (!closed && active < connectionLimit && waiting.length) void start(waiting.shift())
  }
  async function start(request) {
    active += 1
    let leased = false
    try {
      const connection = await connect()
      if (!request.pending || closed) {
        // 握手不能通过 Promise 取消：超时后保留容量直到驱动返回，再释放迟到的连接。
        connection.release()
        return
      }
      let released = false
      const release = (destroy) => {
        if (released) return
        released = true
        try {
          if (destroy) connection.destroy()
          else connection.release()
        } finally { active -= 1; drain() }
      }
      // 每次申请独立包装器，旧租约重复释放不能归还后来重用的连接。
      const lease = Object.create(connection)
      for (const method of ['query', 'execute', 'beginTransaction', 'commit', 'rollback']) {
        if (typeof connection[method] === 'function') lease[method] = connection[method].bind(connection)
      }
      lease.release = () => release(false)
      lease.destroy = () => release(true)
      leased = true
      finish(request, null, lease)
    } catch (error) {
      finish(request, error)
    } finally {
      if (!leased) { active -= 1; drain() }
    }
  }

  pool.getConnection = () => {
    if (closed) return Promise.reject(new Error('数据库连接池已关闭'))
    if (active >= connectionLimit && waiting.length >= queueLimit) {
      const error = new Error('数据库连接池等待队列已满')
      error.code = 'DB_CONNECTION_QUEUE_FULL'
      return Promise.reject(error)
    }
    return new Promise((resolve, reject) => {
      const request = { pending: true, resolve, reject, timer: null }
      request.timer = setTimeout(() => {
        const index = waiting.indexOf(request)
        if (index >= 0) waiting.splice(index, 1)
        const error = new Error(`数据库连接池等待超过 ${acquireTimeoutMs}ms`)
        error.code = 'DB_CONNECTION_ACQUIRE_TIMEOUT'
        finish(request, error)
      }, acquireTimeoutMs)
      request.timer.unref?.()
      pending.add(request)
      if (active < connectionLimit) void start(request)
      else waiting.push(request)
    })
  }
  pool.end = () => {
    if (ending) return ending
    closed = true
    waiting.length = 0
    for (const request of pending) finish(request, new Error('数据库连接池已关闭'))
    ending = Promise.resolve().then(end)
    return ending
  }
  return pool
}