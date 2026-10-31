import { setImmediate as yieldTurn } from 'node:timers/promises'
import { readNumberEnv } from '../utils/numbers.mjs'

const chunkCharacters = readNumberEnv('HTTP_JSON_CHUNK_CHARACTERS', 32 * 1024, { integer: true, min: 1024, max: 256 * 1024 })

function* quoted(value) {
  yield '"'
  for (let offset = 0; offset < value.length;) {
    let end = Math.min(value.length, offset + chunkCharacters)
    // 不在代理对中间切开；未配对码元仍交给原生 stringify 按规范转义。
    if (end < value.length && value.charCodeAt(end - 1) >= 0xd800 && value.charCodeAt(end - 1) <= 0xdbff) end -= 1
    yield JSON.stringify(value.slice(offset, end)).slice(1, -1)
    offset = end
  }
  yield '"'
}

function prepared(value, key) {
  if (value !== null && ['object', 'function', 'bigint'].includes(typeof value)) {
    const toJSON = value.toJSON
    if (typeof toJSON === 'function') value = toJSON.call(value, key)
  }
  if (value instanceof Number) value = Number(value)
  else if (value instanceof String) value = String(value)
  else if (value instanceof Boolean) value = Boolean.prototype.valueOf.call(value)
  else if (value instanceof BigInt) JSON.stringify(value)
  return value
}

function* tokens(value, gap, depth, parents) {
  if (value === null) { yield 'null'; return }
  if (typeof value === 'string') { yield* quoted(value); return }
  if (typeof value !== 'object' || JSON.isRawJSON?.(value)) { yield JSON.stringify(value); return }
  if (parents.has(value)) throw new TypeError('Converting circular structure to JSON')
  parents.add(value)
  const array = Array.isArray(value)
  const keys = array ? null : Object.keys(value)
  const length = array ? value.length : keys.length
  const indent = gap.repeat(depth + 1)
  let emitted = false
  yield array ? '[' : '{'
  for (let index = 0; index < length; index++) {
    const key = array ? String(index) : keys[index]
    let child = prepared(value[key], key)
    if (child === undefined || typeof child === 'function' || typeof child === 'symbol') {
      if (!array) continue
      child = null
    }
    if (emitted) yield ','
    if (gap) yield `\n${indent}`
    if (!array) { yield* quoted(key); yield gap ? ': ' : ':' }
    yield* tokens(child, gap, depth + 1, parents)
    emitted = true
  }
  if (gap && emitted) yield `\n${gap.repeat(depth)}`
  yield array ? ']' : '}'
  parents.delete(value)
}

/** 小响应仍同步返回 Buffer；大正文分块让出事件循环，保留 JSON.stringify 的顺序和转义。 */
export function serializeJson(value, { space = 0, signal } = {}) {
  if (space instanceof Number) space = Number(space)
  else if (space instanceof String) space = String(space)
  const gap = typeof space === 'number' ? ' '.repeat(Math.min(10, Math.max(0, Math.trunc(space))))
    : typeof space === 'string' ? space.slice(0, 10) : ''
  const iterator = tokens(prepared(value, ''), gap, 0, new Set())
  const nextChunk = () => {
    signal?.throwIfAborted()
    const fragments = []
    let characters = 0
    let count = 0
    while (characters < chunkCharacters && count < 2048) {
      const next = iterator.next()
      if (next.done) return { done: true, data: Buffer.from(fragments.join('')) }
      if (next.value === undefined) throw new TypeError('JSON response is undefined')
      fragments.push(next.value)
      characters += next.value.length
      count += 1
    }
    return { done: false, data: Buffer.from(fragments.join('')) }
  }
  const first = nextChunk()
  if (first.done) return first.data
  return (async function* () {
    try {
      let current = first
      while (true) {
        await yieldTurn(undefined, { signal })
        if (current.data.length) yield current.data
        if (current.done) return
        current = nextChunk()
      }
    } finally { iterator.return() }
  })()
}

export async function serializeJsonBuffer(value, options) {
  const result = serializeJson(value, options)
  if (Buffer.isBuffer(result)) return result
  const chunks = []
  for await (const chunk of result) chunks.push(chunk)
  return Buffer.concat(chunks)
}

/** 仅累计UTF-8输出大小，超过预算即停，不为备份预检额外物化整份JSON。 */
export async function jsonByteLength(value, { maxBytes = Infinity, ...options } = {}) {
  const result = serializeJson(value, options)
  if (Buffer.isBuffer(result)) return result.length
  let bytes = 0
  for await (const chunk of result) {
    bytes += chunk.length
    if (bytes > maxBytes) break
  }
  return bytes
}