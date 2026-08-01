import { parentPort, workerData } from 'node:worker_threads'
import { createSqliteConnection } from './sqlite.mjs'

const connection = await createSqliteConnection(workerData)

function serializedError(error) {
  return {
    message: `${error?.message ?? error}`,
    code: error?.code,
    sqliteSql: error?.sqliteSql,
    stack: error?.stack,
  }
}

parentPort.on('message', async (message) => {
  const { id, method, args = [] } = message ?? {}
  try {
    if (!['query', 'beginTransaction', 'commit', 'rollback', 'close'].includes(method)) {
      throw new Error(`不支持的 SQLite Worker 方法：${method}`)
    }
    const result = method === 'close'
      ? connection.close()
      : await connection[method](...args)
    parentPort.postMessage({ id, ok: true, result })
  } catch (error) {
    parentPort.postMessage({ id, ok: false, error: serializedError(error) })
  }
})
