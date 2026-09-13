import { mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import path from 'node:path'

const warnedUnsupportedSqlite = new Set()
const translatedSqlCache = new Map()
const SQLITE_TRANSLATION_CACHE_LIMIT = 1000
const SQLITE_STATEMENT_CACHE_LIMIT = 500
function warnUnsupportedSqlite(statement, reason) {
  const normalized = `${statement ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 160)
  const key = `${reason}::${normalized}`
  if (warnedUnsupportedSqlite.has(key)) return
  warnedUnsupportedSqlite.add(key)
  console.warn(`[sqlite] ${reason}（SQLite 已跳过，可能与 MySQL 行为分叉）：${normalized}`)
}

function handleUnsupportedSqlite(statement, reason) {
  if (`${process.env.SQLITE_UNSUPPORTED_SQL ?? ''}`.trim().toLowerCase() === 'warn') {
    warnUnsupportedSqlite(statement, reason)
    return
  }
  const normalized = `${statement ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 160)
  const error = new Error(`[sqlite] ${reason}：${normalized}`)
  error.code = 'SQLITE_UNSUPPORTED_SQL'
  error.sqliteSql = `${statement ?? ''}`
  throw error
}

function sqliteError(error) {
  const message = `${error?.message ?? error}`
  if (/unique constraint failed/i.test(message)) error.code = 'ER_DUP_ENTRY'
  return error
}

function normalizeDate(value) {
  if (!value) return null
  const date = new Date(`${value}`.replace(' ', 'T') + (/[zZ]|[+-]\d\d:\d\d$/.test(`${value}`) ? '' : 'Z'))
  return Number.isNaN(date.getTime()) ? null : date
}

function mysqlDateFormat(value, format) {
  const date = normalizeDate(value)
  if (!date) return value ?? null
  const parts = {
    '%Y': `${date.getUTCFullYear()}`.padStart(4, '0'),
    '%m': `${date.getUTCMonth() + 1}`.padStart(2, '0'),
    '%d': `${date.getUTCDate()}`.padStart(2, '0'),
    '%H': `${date.getUTCHours()}`.padStart(2, '0'),
    '%i': `${date.getUTCMinutes()}`.padStart(2, '0'),
    '%s': `${date.getUTCSeconds()}`.padStart(2, '0'),
  }
  return Object.entries(parts).reduce((output, [token, part]) => output.replaceAll(token, part), `${format}`)
}

function normalizeColumnTypes(sql) {
  return sql
    .replace(/\bAS\s+UNSIGNED\b/gi, 'AS INTEGER')
    .replace(/\bBIGINT\s+UNSIGNED\b/gi, 'INTEGER')
    .replace(/\bINT\s+UNSIGNED\b/gi, 'INTEGER')
    .replace(/\bTINYINT\s*\(\s*1\s*\)/gi, 'INTEGER')
    .replace(/\b(?:VAR)?CHAR\s*\(\s*\d+\s*\)/gi, 'TEXT')
    .replace(/\bLONGTEXT\b/gi, 'TEXT')
    .replace(/\bMEDIUMTEXT\b/gi, 'TEXT')
    .replace(/\bDATETIME\b/gi, 'TEXT')
    .replace(/\bTIMESTAMP\b/gi, 'TEXT')
    .replace(/\bDOUBLE\b/gi, 'REAL')
    .replace(/\bDECIMAL\s*\([^)]*\)/gi, 'REAL')
    .replace(/\bENUM\s*\([^)]*\)/gi, 'TEXT')
    .replace(/\bINT\b/gi, 'INTEGER')
    .replace(/\s+ON\s+UPDATE\s+CURRENT_TIMESTAMP/gi, '')
    .replace(/\s+UNSIGNED\b/gi, '')
}

function createTableSql(source) {
  // 中文注释：MySQL 建表内联 KEY 在 SQLite 没有等价语法，此前被整体剥除——桌面形态因此
  // 大面积缺索引（20k 素材实测 2468ms→18ms，137 倍差距）。现收集转换为建表后的
  // CREATE INDEX 伴随语句（query() 检测多语句走 exec）。FULLTEXT KEY 仍剥除：
  // B-tree 复制全文对 LIKE 查询无收益，只有写放大与库膨胀。
  const tableName = source.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?(\w+)`?/i)?.[1] ?? ''
  const automaticTimestampColumns = [...source.matchAll(
    /\b(\w+)\s+TIMESTAMP\b[^,\n]*\bON\s+UPDATE\s+CURRENT_TIMESTAMP\b/gi,
  )].map((match) => match[1])
  const extraIndexes = []
  let sql = source
    .replace(/\)\s*ENGINE\s*=\s*\w+[\s\S]*$/i, ')')
    .replace(/\s+DEFAULT\s+CHARSET\s*=\s*\w+/gi, '')
    .replace(/\s+CHARACTER\s+SET\s+\w+/gi, '')
    .replace(/\s+COLLATE\s*=\s*\w+/gi, '')
    .replace(/\s+COLLATE\s+utf8mb4_unicode_ci/gi, ' COLLATE NOCASE')
    .replace(/(\bid\s+)BIGINT\s+UNSIGNED\s+NOT\s+NULL\s+AUTO_INCREMENT/gi, '$1INTEGER PRIMARY KEY AUTOINCREMENT')
    .replace(/^\s*FULLTEXT\s+KEY\s+\w+\s*\([^\n]+\),?\s*$/gim, '')
    .replace(/^\s*KEY\s+(\w+)\s*\(([^\n]+?)\),?\s*$/gim, (_match, name, columns) => {
      if (tableName) {
        // 中文注释：列前缀长度（如 thumbnail_path(191)）SQLite 不支持，去掉后建全列索引。
        extraIndexes.push(`CREATE INDEX IF NOT EXISTS ${name} ON ${tableName} (${columns.replace(/(\w+)\s*\(\s*\d+\s*\)/g, '$1')})`)
      }
      return ''
    })
    .replace(/UNIQUE\s+KEY\s+\w+\s*\(([^)]+)\)/gi, 'UNIQUE ($1)')
    .replace(/\b(\w+)\s*\(\s*\d+\s*\)/g, '$1')
  if (/PRIMARY KEY AUTOINCREMENT/i.test(sql)) {
    sql = sql.replace(/^\s*PRIMARY\s+KEY\s*\(\s*id\s*\),?\s*$/gim, '')
  }
  sql = normalizeColumnTypes(sql)
    .replace(/,\s*\)/g, '\n)')
  const timestampTriggers = tableName ? automaticTimestampColumns.map((column) =>
    // 中文注释：SQLite 没有 ON UPDATE 列语法；启动时为既有表幂等补齐等价触发器。
    `CREATE TRIGGER IF NOT EXISTS ${tableName}_${column}_touch AFTER UPDATE ON ${tableName}
     FOR EACH ROW WHEN NEW.${column} IS OLD.${column}
     BEGIN UPDATE ${tableName} SET ${column} = CURRENT_TIMESTAMP WHERE rowid = NEW.rowid; END`) : []
  const companions = [...extraIndexes, ...timestampTriggers]
  return companions.length ? `${sql};\n${companions.join(';\n')}` : sql
}

function intervalSql(sql) {
  const unitSeconds = { SECOND: 1, MINUTE: 60, HOUR: 3600, DAY: 86400 }
  let output = sql
  output = output.replace(/DATE_(ADD|SUB)\((NOW\(\)|CURDATE\(\)|CURRENT_TIMESTAMP|date\('now'\)|[\w.]+),\s*INTERVAL\s+(\?|\d+)\s+(SECOND|MINUTE|HOUR|DAY)\)/gi,
    (_match, operation, value, amount, unit) => {
      const sign = operation.toUpperCase() === 'ADD' ? '+' : '-'
      return `datetime(${value}, '${sign}' || ${amount} || ' ${unit.toLowerCase()}s')`
    })
  output = output.replace(/TIMESTAMPDIFF\((SECOND|MINUTE|HOUR|DAY),\s*(COALESCE\([^)]*\)|[\w.]+),\s*(CURRENT_TIMESTAMP|date\('now'\)|[\w.]+)\)/gi,
    (_match, unit, start, end) => {
      const divisor = unitSeconds[unit.toUpperCase()] ?? 1
      return `CAST((julianday(${end}) - julianday(${start})) * 86400 / ${divisor} AS INTEGER)`
    })
  return output
}

function alterIndexSql(sql) {
  const add = sql.match(/^\s*ALTER\s+TABLE\s+(\w+)\s+ADD\s+(UNIQUE\s+|FULLTEXT\s+)?KEY\s+(\w+)\s*\(([^)]+(?:\)\s*)?)\)\s*$/i)
  if (add) {
    const [, table, kind = '', name, columns] = add
    // 中文注释：FULLTEXT KEY 在 SQLite 侧直接跳过——翻成普通 B-tree 只是把全文复制进索引，
    // LIKE '%x%' 查询用不上它，写入与库体积却要全额买单（真正的全文方案见 FTS5 专项）。
    if (/FULLTEXT/i.test(kind)) return ''
    const normalizedColumns = columns.replace(/(\w+)\s*\(\s*\d+\s*\)/g, '$1')
    return `CREATE ${/UNIQUE/i.test(kind) ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${name} ON ${table} (${normalizedColumns})`
  }
  const drop = sql.match(/^\s*ALTER\s+TABLE\s+\w+\s+DROP\s+INDEX\s+(\w+)\s*$/i)
  if (drop) return `DROP INDEX IF EXISTS ${drop[1]}`
  if (/^\s*ALTER\s+TABLE\s+\w+\s+MODIFY\s+COLUMN/i.test(sql)) return ''
  return sql
}

export function translateMysqlSql(source) {
  const cacheKey = `${source ?? ''}`
  const cached = translatedSqlCache.get(cacheKey)
  if (cached !== undefined) return cached
  let sql = cacheKey.trim().replace(/;\s*$/, '')
  if (!sql) return ''
  if (/^SET\s+TRANSACTION\s+ISOLATION\s+LEVEL\b/i.test(sql)) return ''
  if (/^START\s+TRANSACTION(?:\s+WITH\s+CONSISTENT\s+SNAPSHOT)?$/i.test(sql)) return 'BEGIN'
  if (/^CREATE\s+TABLE/i.test(sql)) return createTableSql(sql)
  sql = alterIndexSql(sql)
  if (!sql) return ''
  sql = normalizeColumnTypes(sql)
    .replace(/^UPDATE\s+(\w+)\s+(\w+)\s+SET\s+\2\./i, 'UPDATE $1 AS $2 SET ')
    .replace(/INSERT\s+IGNORE/gi, 'INSERT OR IGNORE')
    .replace(/\s+FOR\s+UPDATE\b/gi, '')
    .replace(/\bCURRENT_TIMESTAMP\s*\(\s*\d+\s*\)/gi, 'CURRENT_TIMESTAMP')
    .replace(/\bNOW\(\)/gi, 'CURRENT_TIMESTAMP')
    .replace(/\bCURDATE\(\)/gi, "date('now')")
    .replace(/DATE_SUB\(CURRENT_TIMESTAMP,\s*INTERVAL\s+\?\s+DAY\)/gi, "datetime(CURRENT_TIMESTAMP, '-' || ? || ' days')")
    .replace(/ON\s+DUPLICATE\s+KEY\s+UPDATE/gi, 'ON CONFLICT DO UPDATE SET')
    .replace(/VALUES\((\w+)\)/gi, 'excluded.$1')
    .replace(/(GENERATED\s+ALWAYS\s+AS\s*\([\s\S]+\))\s+STORED$/i, '$1 VIRTUAL')
    .replace(/\bLAST_INSERT_ID\(\)/gi, 'last_insert_rowid()')
    .replace(/\s+COLLATE\s+utf8mb4_unicode_ci/gi, ' COLLATE NOCASE')
    // MySQL 用两个反斜杠表示单字符转义符，SQLite 字符串不会按该规则折叠。
    .replace(/\s+ESCAPE\s+'\\\\'/gi, " ESCAPE '\\'")
  sql = intervalSql(sql)
  const limitedDelete = sql.match(/^DELETE\s+FROM\s+(\w+)\s+WHERE\s+([\s\S]+)\s+LIMIT\s+(\?|\d+)$/i)
  if (limitedDelete) {
    const [, table, where, limit] = limitedDelete
    return `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${where} LIMIT ${limit})`
  }
  translatedSqlCache.set(cacheKey, sql)
  if (translatedSqlCache.size > SQLITE_TRANSLATION_CACHE_LIMIT) {
    translatedSqlCache.delete(translatedSqlCache.keys().next().value)
  }
  return sql
}

function resultRows(rows) {
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key,
    value instanceof Uint8Array && !Buffer.isBuffer(value) ? Buffer.from(value) : value,
  ])))
}

export class SqliteConnection {
  constructor(database, databasePath, options = {}) {
    this.database = database
    this.databasePath = databasePath
    this.driver = 'sqlite'
    this.readOnly = options.readOnly === true
    this.closed = false
    this.statementCache = new Map()
    // 中文注释：WAL 下 synchronous=NORMAL 是官方推荐组合（掉电最多丢最后一笔事务、不会坏库）；
    // 页缓存和 mmap 按单连接配置，避免连接池把默认内存预算放大数倍。
    const cacheKiB = Math.max(1024, Math.floor(Number(options.cacheKiB) || 16 * 1024))
    const mmapBytes = Math.max(0, Math.floor(Number(options.mmapBytes) || 0))
    database.exec(this.readOnly
      ? `PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA query_only = ON; PRAGMA cache_size = -${cacheKiB}; PRAGMA mmap_size = ${mmapBytes};`
      : 'PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; ' +
        `PRAGMA synchronous = NORMAL; PRAGMA cache_size = -${cacheKiB}; PRAGMA mmap_size = ${mmapBytes}; PRAGMA temp_store = MEMORY;`)
    database.function('CONCAT', { varargs: true }, (...values) => values.filter((value) => value !== null).join(''))
    database.function('GREATEST', { varargs: true }, (...values) => Math.max(...values.map(Number)))
    database.function('LEAST', { varargs: true }, (...values) => Math.min(...values.map(Number)))
    database.function('IF', (condition, truthy, falsy) => condition ? truthy : falsy)
    database.function('CHAR_LENGTH', { deterministic: true }, (value) => [...`${value ?? ''}`].length)
    database.function('OCTET_LENGTH', { deterministic: true }, (value) => Buffer.byteLength(`${value ?? ''}`, 'utf8'))
    database.function('FIELD', { varargs: true }, (value, ...candidates) => candidates.findIndex((candidate) => candidate === value) + 1)
    database.function('STR_TO_DATE', (value, format) => {
      void format
      return normalizeDate(value)?.toISOString().replace('T', ' ').slice(0, 19) ?? null
    })
    database.function('DATE_FORMAT', mysqlDateFormat)
    database.function('HOUR', (value) => normalizeDate(value)?.getUTCHours() ?? null)
    database.function('SHA2', (value, bits) => createHash(Number(bits) === 512 ? 'sha512' : 'sha256')
      .update(`${value ?? ''}`)
      .digest('hex'))
    database.function('SUBSTRING_INDEX', (value, delimiter, count) => {
      const parts = `${value ?? ''}`.split(`${delimiter ?? ''}`)
      const size = Number(count)
      if (!Number.isFinite(size) || size === 0) return ''
      return size > 0 ? parts.slice(0, size).join(`${delimiter}`) : parts.slice(size).join(`${delimiter}`)
    })
    database.function('REGEXP', (pattern, value) => {
      try { return new RegExp(`${pattern}`, 'iu').test(`${value ?? ''}`) ? 1 : 0 } catch { return 0 }
    })
  }

  async query(source, params = []) {
    let raw = `${source ?? ''}`.trim()
    let queryParams = params
    const bulkValuesPattern = /\bVALUES\s+\?(?=\s+(?:ON\s+DUPLICATE\s+KEY|ON\s+CONFLICT)|\s*$)/i
    const bulkRows = Array.isArray(params) && params.length === 1 && Array.isArray(params[0])
      ? params[0].filter(Array.isArray)
      : []
    if (bulkValuesPattern.test(raw) && bulkRows.length) {
      const placeholders = bulkRows.map((row) => `(${row.map(() => '?').join(', ')})`).join(', ')
      raw = raw.replace(bulkValuesPattern, `VALUES ${placeholders}`)
      queryParams = bulkRows.flat()
    }
    if (/^SELECT\s+DATABASE\(\)/i.test(raw)) return [[{ database_name: this.databasePath }], []]
    if (/^SELECT\s+GET_LOCK/i.test(raw)) return [[{ acquired: 1 }], []]
    if (/^SELECT\s+RELEASE_LOCK/i.test(raw)) return [[{ released: 1 }], []]
    if (/^UPDATE\s+`?[\w$]+`?(?:\s+(?:AS\s+)?`?[\w$]+`?)?\s+(?:(?:INNER|LEFT|RIGHT|CROSS)\s+)?JOIN\b/i.test(raw)) {
      handleUnsupportedSqlite(raw, 'UPDATE ... JOIN 未翻译')
      return [{ affectedRows: 0 }, []]
    }
    const sql = translateMysqlSql(raw)
    if (!sql) {
      if (/^(?:INSERT|UPDATE|DELETE|REPLACE|SELECT|WITH)\b/i.test(raw)) {
        handleUnsupportedSqlite(raw, '数据语句翻译结果为空')
      }
      return [{ affectedRows: 0 }, []]
    }
    const addColumn = sql.match(/^ALTER\s+TABLE\s+`?(\w+)`?\s+ADD\s+COLUMN\s+`?(\w+)`?/i)
    if (addColumn) {
      // 迁移幂等性直接读取 SQLite 元数据，不依赖不同 SQLite 版本的英文错误文案。
      const [, table, column] = addColumn
      const columns = this.database.prepare(`PRAGMA table_info("${table}")`).all()
      if (columns.some((entry) => `${entry.name}`.toLowerCase() === column.toLowerCase())) {
        return [{ affectedRows: 0, changedRows: 0, insertId: 0 }, []]
      }
    }
    try {
      // 中文注释：CREATE TABLE 翻译结果可能携带内联 KEY 转出的 CREATE INDEX 伴随语句（无参数 DDL），走多语句 exec。
      if (/^CREATE\s+TABLE/i.test(sql) && sql.includes(';')) {
        this.database.exec(sql)
        return [{ affectedRows: 0, changedRows: 0, insertId: 0 }, []]
      }
      let statement = this.statementCache.get(sql)
      if (!statement) {
        statement = this.database.prepare(sql)
        this.statementCache.set(sql, statement)
        if (this.statementCache.size > SQLITE_STATEMENT_CACHE_LIMIT) {
          this.statementCache.delete(this.statementCache.keys().next().value)
        }
      }
      const values = Array.isArray(queryParams) ? queryParams.map((value) => value === undefined ? null : value) : []
      if (/^(?:SELECT|WITH|PRAGMA|EXPLAIN)\b/i.test(sql)) return [resultRows(statement.all(...values)), []]
      const result = statement.run(...values)
      return [{
        affectedRows: Number(result.changes ?? 0),
        changedRows: Number(result.changes ?? 0),
        insertId: bulkRows.length
          ? Math.max(0, Number(result.lastInsertRowid ?? 0) - Number(result.changes ?? 0) + 1)
          : Number(result.lastInsertRowid ?? 0),
      }, []]
    } catch (error) {
      error.sqliteSql = sql
      if (process.env.SQLITE_DEBUG === '1') console.error(`[sqlite] ${sql}`)
      throw sqliteError(error)
    }
  }

  execute(source, params = []) {
    return this.query(source, params)
  }

  async beginTransaction() { this.database.exec('BEGIN IMMEDIATE') }
  async commit() { this.database.exec('COMMIT') }
  async rollback() {
    try { this.database.exec('ROLLBACK') } catch { /* no active transaction */ }
  }
  release() { this.close() }
  async end() { this.close() }
  close() {
    if (this.closed) return
    this.closed = true
    this.statementCache.clear()
    this.database.close()
  }
}

export async function createSqliteConnection(config) {
  const { DatabaseSync } = await import('node:sqlite')
  const databasePath = path.resolve(config.path)
  const readOnly = config.readOnly === true
  if (!readOnly) await mkdir(path.dirname(databasePath), { recursive: true })
  return new SqliteConnection(new DatabaseSync(databasePath, { readOnly }), databasePath, {
    cacheKiB: config.cacheKiB,
    mmapBytes: config.mmapBytes,
    readOnly,
  })
}

export function createSqliteWorkerConnection(config) {
  const pending = new Map()
  const queryTimeoutMs = Math.max(1000, Number(config.queryTimeoutMs) || 45_000)
  let requestId = 0
  let closed = false
  let fatalError = null
  let worker = null

  const rejectPending = (error, instance = worker) => {
    if (instance !== worker) return
    fatalError = error
    for (const request of pending.values()) {
      clearTimeout(request.timeoutId)
      request.reject(error)
    }
    pending.clear()
    instance?.unref()
  }

  const startWorker = () => {
    const instance = new Worker(new URL('./sqlite-worker.mjs', import.meta.url), {
      workerData: {
        path: path.resolve(config.path),
        cacheKiB: config.cacheKiB,
        mmapBytes: config.mmapBytes,
        readOnly: config.readOnly === true,
      },
    })
    worker = instance
    fatalError = null
    instance.unref()
    instance.on('message', (message) => {
      if (instance !== worker) return
      const request = pending.get(message?.id)
      if (!request) return
      pending.delete(message.id)
      clearTimeout(request.timeoutId)
      if (!pending.size) instance.unref()
      if (message.ok) request.resolve(restoreWorkerBuffers(message.result))
      else {
        const error = new Error(message.error?.message ?? 'SQLite Worker 执行失败')
        Object.assign(error, message.error ?? {})
        request.reject(error)
      }
    })
    instance.on('error', (error) => rejectPending(error, instance))
    instance.on('exit', (code) => {
      if (instance !== worker) return
      if (!closed && code !== 0) rejectPending(new Error(`SQLite Worker 异常退出：${code}`), instance)
      worker = null
    })
    return instance
  }

  startWorker()

  const call = (method, args = []) => {
    if (closed) return Promise.reject(new Error('SQLite Worker 已关闭'))
    if (!worker) startWorker()
    if (fatalError) return Promise.reject(fatalError)
    requestId += 1
    return new Promise((resolve, reject) => {
      const instance = worker
      const currentRequestId = requestId
      instance.ref()
      const timeoutId = setTimeout(() => {
        if (pending.get(currentRequestId)?.timeoutId !== timeoutId) return
        const error = new Error(`SQLite 查询执行超过 ${queryTimeoutMs}ms`)
        error.code = 'DB_QUERY_TIMEOUT'
        rejectPending(error, instance)
        worker = null
        void instance.terminate()
      }, queryTimeoutMs)
      timeoutId.unref?.()
      pending.set(currentRequestId, { resolve, reject, timeoutId })
      instance.postMessage({ id: currentRequestId, method, args })
    })
  }

  return {
    driver: 'sqlite',
    databasePath: path.resolve(config.path),
    query: (source, params = []) => call('query', [source, params]),
    execute: (source, params = []) => call('query', [source, params]),
    beginTransaction: () => call('beginTransaction'),
    commit: () => call('commit'),
    rollback: () => call('rollback'),
    release() {},
    async end() {
      if (closed) return
      await call('close').catch(() => undefined)
      closed = true
      const instance = worker
      worker = null
      await instance?.terminate()
      rejectPending(new Error('SQLite Worker 已关闭'))
    },
  }
}

function restoreWorkerBuffers(value) {
  if (value instanceof Uint8Array && !Buffer.isBuffer(value)) return Buffer.from(value)
  if (Array.isArray(value)) return value.map(restoreWorkerBuffers)
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, restoreWorkerBuffers(entry)]))
  }
  return value
}

export function createSqlitePool(config, options = {}) {
  let closing = false
  const acquireTimeoutMs = Math.max(1, Number(options.acquireTimeoutMs) || 15_000)
  const queueLimit = Math.max(1, Number(options.queueLimit) || 200)
  const closeWaiters = []
  const groups = []

  const createLeaseGroup = (size, readOnly) => {
    const waiters = []
    const states = Array.from({ length: size }, () => ({ leased: false, connectionPromise: null }))
    const group = { states, waiters }
    groups.push(group)
    const release = (state) => {
      let next
      while ((next = waiters.shift())) {
        if (!next.active) continue
        next.active = false
        clearTimeout(next.timeoutId)
        next.resolve(state)
        return
      }
      state.leased = false
      if (groups.every((entry) => entry.states.every((candidate) => !candidate.leased))) {
        while (closeWaiters.length) closeWaiters.shift()()
      }
    }
    return async () => {
      if (closing) throw new Error('SQLite 连接池已关闭')
      let state = states.find((candidate) => !candidate.leased)
      if (state) state.leased = true
      else {
      if (waiters.filter((waiter) => waiter.active).length >= queueLimit) {
        const error = new Error('SQLite 连接池等待队列已满')
        error.code = 'DB_CONNECTION_QUEUE_FULL'
        throw error
      }
        state = await new Promise((resolve, reject) => {
        const waiter = { active: true, resolve, reject, timeoutId: null }
        waiter.timeoutId = setTimeout(() => {
          if (!waiter.active) return
          waiter.active = false
          // 中文注释：租约长期占用时也必须回收超时请求，避免失效队列绕过 queueLimit 无限增长。
          const index = waiters.indexOf(waiter)
          if (index >= 0) waiters.splice(index, 1)
          const error = new Error(`SQLite 连接池等待超过 ${acquireTimeoutMs}ms`)
          error.code = 'DB_CONNECTION_ACQUIRE_TIMEOUT'
          reject(error)
        }, acquireTimeoutMs)
        waiter.timeoutId.unref?.()
        waiters.push(waiter)
      })
      }
      try {
        state.connectionPromise ??= Promise.resolve(createSqliteWorkerConnection({
          ...config,
          cacheKiB: options.cacheKiB,
          mmapBytes: options.mmapBytes,
          queryTimeoutMs: options.queryTimeoutMs,
          readOnly,
        }))
        const conn = await state.connectionPromise
        let released = false
        return {
          driver: conn.driver,
          databasePath: conn.databasePath,
          query: conn.query,
          execute: conn.execute,
          beginTransaction: conn.beginTransaction,
          commit: conn.commit,
          rollback: conn.rollback,
          release() {
            if (released) return
            released = true
            release(state)
          },
          end() { this.release() },
        }
      } catch (error) {
        state.connectionPromise = null
        release(state)
        throw error
      }
    }
  }

  // 中文注释：模型推理可在无事务阶段占用连接；少量独立写租约避免普通保存被网络/模型等待拖死。
  const acquireWrite = createLeaseGroup(Math.max(1, Math.floor(Number(options.writeConnectionLimit ?? 1) || 1)), false)
  const acquireRead = createLeaseGroup(Math.max(1, Math.floor(Number(options.readConnectionLimit) || 3)), true)

  return {
    getConnection: acquireWrite,
    getReadConnection: acquireRead,
    async end() {
      closing = true
      // 中文注释：关闭后只等待已发出的租约，排队请求不能在 release 时继续取得连接。
      for (const group of groups) {
        for (const waiter of group.waiters.splice(0)) {
          if (!waiter.active) continue
          waiter.active = false
          clearTimeout(waiter.timeoutId)
          waiter.reject(new Error('SQLite 连接池已关闭'))
        }
      }
      if (groups.some((group) => group.states.some((state) => state.leased))) {
        await new Promise((resolve) => closeWaiters.push(resolve))
      }
      await Promise.all(groups.flatMap((group) => group.states.map(async (state) => {
        await (await state.connectionPromise)?.end()
        state.connectionPromise = null
      })))
    },
  }
}