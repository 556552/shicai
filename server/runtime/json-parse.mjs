import { setImmediate as yieldTurn } from 'node:timers/promises'
import { createWorkerTaskRunner } from '../utils/worker-task-runner.mjs'
import { httpError } from '../utils/errors.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'

const threshold = readNumberEnv('HTTP_JSON_PARSE_WORKER_BYTES', 1024 * 1024, { integer: true, min: 16 * 1024 })
const parse = createWorkerTaskRunner(new URL('./json-parse-worker.mjs', import.meta.url), {
  label: 'JSON 解析',
  timeoutMs: readNumberEnv('HTTP_JSON_PARSE_TIMEOUT_MS', 30_000, { integer: true, min: 1000, max: 600_000 }),
  maxPending: readNumberEnv('HTTP_JSON_PARSE_MAX_PENDING', 4, { integer: true, min: 1, max: 32 }),
})

export async function parseJsonBody(chunks, bytes, signal, { fatal = true, ignoreBOM = false } = {}) {
  signal?.throwIfAborted()
  if (!bytes) return {}
  if (bytes < threshold) {
    const text = new TextDecoder('utf-8', { fatal, ignoreBOM }).decode(Buffer.concat(chunks, bytes))
    return text ? JSON.parse(text) : {}
  }
  try {
    // 每块均为当前请求独占的ArrayBuffer，转移所有权，避免主线程合并长字符串和复制大正文。
    return await parse({ chunks, bytes, fatal, ignoreBOM }, { signal, transferList: chunks.map((chunk) => chunk.buffer) })
  } catch (error) {
    if (/队列已满|超时|工作线程已退出/.test(error.message)) throw httpError(error.message, 503)
    throw error
  }
}

/** ZIP的manifest可能引用整个归档Buffer；只转移独占副本，不能分离调用方仍需校验的归档。 */
export async function parseJsonBuffer(buffer, { signal, fatal = true } = {}) {
  signal?.throwIfAborted()
  if (!buffer.length) throw new SyntaxError('Unexpected end of JSON input')
  if (buffer.length < threshold) return parseJsonBody([buffer], buffer.length, signal, { fatal, ignoreBOM: true })
  const chunks = []
  for (let offset = 0; offset < buffer.length; offset += 256 * 1024) {
    signal?.throwIfAborted()
    chunks.push(Uint8Array.from(buffer.subarray(offset, offset + 256 * 1024)))
    if (chunks.length % 4 === 0) await yieldTurn(undefined, { signal })
  }
  return parseJsonBody(chunks, buffer.length, signal, { fatal, ignoreBOM: true })
}