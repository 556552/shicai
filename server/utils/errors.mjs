export function errorMessage(error) {
  return error instanceof Error ? error.message : '操作失败'
}

export function httpError(message, statusCode = 400) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

const TRANSACTION_INVALIDATING_CODES = new Set([
  'ER_LOCK_DEADLOCK',
  'ER_LOCK_WAIT_TIMEOUT',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'PROTOCOL_PACKETS_OUT_OF_ORDER',
  'PROTOCOL_SEQUENCE_TIMEOUT',
])

export function isTransactionInvalidatingError(error) {
  return TRANSACTION_INVALIDATING_CODES.has(`${error?.code ?? ''}`)
}

const TRANSIENT_INFRASTRUCTURE_CODES = new Set([
  'DB_CONNECTION_ACQUIRE_TIMEOUT',
  'DB_CONNECTION_QUEUE_FULL',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENETUNREACH',
  'ER_CON_COUNT_ERROR',
  'ER_LOCK_DEADLOCK',
  'ER_LOCK_WAIT_TIMEOUT',
  'ER_QUERY_TIMEOUT',
  'ER_SERVER_SHUTDOWN',
  'ETIMEDOUT',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'PROTOCOL_PACKETS_OUT_OF_ORDER',
  'PROTOCOL_SEQUENCE_TIMEOUT',
  'SQLITE_BUSY',
  'SQLITE_IOERR',
  'SQLITE_LOCKED',
])
const STORAGE_CAPACITY_CODES = new Set(['EDQUOT', 'ENOSPC', 'SQLITE_FULL'])
const INTERNAL_FAILURE_CODES = new Set([
  'EACCES',
  'DB_CONFIG_INVALID',
  'DB_PASSWORD_FILE_UNAVAILABLE',
  'EBADF',
  'EIO',
  'EMFILE',
  'ENFILE',
  'ENOENT',
  'EROFS',
  'ER_BAD_DB_ERROR',
  'ER_BAD_FIELD_ERROR',
  'ER_NO_SUCH_TABLE',
  'ER_PARSE_ERROR',
  'SQLITE_CORRUPT',
  'SQLITE_CANTOPEN',
  'SQLITE_ERROR',
  'SQLITE_NOTADB',
])

// 中文注释：业务校验仍保留原有 4xx 文案；数据库、磁盘和程序错误统一转为可重试且不泄露内部结构的响应。
export function publicHttpError(error) {
  const explicitStatus = Number(error?.statusCode)
  if (Number.isInteger(explicitStatus) && explicitStatus >= 400 && explicitStatus <= 599) {
    return {
      statusCode: explicitStatus,
      message: errorMessage(error),
      code: error?.code,
      details: error?.details,
    }
  }
  const code = `${error?.code ?? ''}`
  if (STORAGE_CAPACITY_CODES.has(code)) {
    return { statusCode: 507, message: '服务器存储空间不足，请联系管理员处理', code: 'STORAGE_CAPACITY_EXCEEDED' }
  }
  if (TRANSIENT_INFRASTRUCTURE_CODES.has(code)) {
    return { statusCode: 503, message: '数据服务暂时不可用，请稍后重试', code: 'SERVICE_UNAVAILABLE' }
  }
  if (INTERNAL_FAILURE_CODES.has(code) || error instanceof TypeError || error instanceof ReferenceError) {
    return { statusCode: 500, message: '服务器处理请求失败，请凭请求 ID 排查日志', code: 'INTERNAL_ERROR' }
  }
  return { statusCode: 400, message: errorMessage(error), code: error?.code, details: error?.details }
}
