import assert from 'node:assert/strict'
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { readJsonLogLines } from './access.mjs'
import { readLogTail } from './log-tail.mjs'

// 旧版本整窗读取作为相同输入的参照，只用于性能回归验证。
const readTail = process.env.PERF_TEST_BASELINE ? async (handle, size, maxBytes, maxLines) => {
  const buffer = Buffer.allocUnsafe(Math.min(size, maxBytes))
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, Math.max(0, size - maxBytes))
  let text = buffer.subarray(0, bytesRead).toString('utf8')
  if (size > maxBytes) { const boundary = text.indexOf('\n'); text = boundary >= 0 ? text.slice(boundary + 1) : '' }
  return { lines: text.split(/\r?\n/).filter(Boolean).slice(-maxLines), bytesRead }
} : readLogTail

function reference(content, maxBytes, maxLines) {
  const position = Math.max(0, content.length - maxBytes)
  let text = content.subarray(position).toString('utf8')
  if (position > 0) { const boundary = text.indexOf('\n'); text = boundary >= 0 ? text.slice(boundary + 1) : '' }
  return text.split(/\r?\n/).filter(Boolean).slice(-maxLines)
}

test('log tail reads only enough blocks for requested rows and preserves the existing budget semantics', async () => {
  const content = Buffer.from(Array.from({ length: 100000 }, (_, id) => JSON.stringify({ id, text: '中文😀'.repeat(10) })).join('\n'))
  let readBytes = 0
  const handle = { async read(buffer, offset, length, position) {
    const bytesRead = content.copy(buffer, offset, position, position + length)
    readBytes += bytesRead
    return { bytesRead }
  } }
  const result = await readTail(handle, content.length, content.length, 20)
  assert.deepEqual(result.lines, reference(content, content.length, 20))
  assert.ok(readBytes <= 64 * 1024, `read ${readBytes} bytes for twenty tail rows`)
  assert.equal(result.bytesRead, readBytes)
})

test('log tail matches the previous whole-window decoder across UTF-8, CRLF, blank lines and partial windows', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'shicai-log-tail-'))
  const file = path.join(directory, 'tail.log')
  try {
    for (let seed = 0; seed < 12; seed++) {
      const content = Buffer.from(Array.from({ length: 90 }, (_, index) => index % 7 === 0 ? '' : `row${index}:` + '中😀x'.repeat((index * 53 + seed * 23) % 500)).join(seed % 2 ? '\n' : '\r\n') + (seed % 3 ? '\r' : '\n'))
      await writeFile(file, content)
      const handle = await open(file, 'r')
      try {
        for (const bytes of [1, 3, 65536, 65537, content.length]) for (const count of [1, 8, 200]) {
          assert.deepEqual((await readTail(handle, content.length, bytes, count)).lines, reference(content, bytes, count), `${seed}/${bytes}/${count}`)
        }
      } finally { await handle.close() }
    }
    const partial = '中'.repeat(30000)
    await writeFile(file, `${partial}\n{"id":3}\n`)
    await writeFile(`${file}.2026-01`, '{"id":1}\n{"id":2}\n')
    assert.deepEqual(await readJsonLogLines(file, { maxLines: 3, maxBytes: 65536 }), ['{"id":3}'])
    assert.deepEqual((await readJsonLogLines(file, { maxLines: 3, maxBytes: 200000 })).map((line) => line.length > 100 ? 'long' : line), ['{"id":2}', 'long', '{"id":3}'])
  } finally { await rm(directory, { recursive: true, force: true }) }
})