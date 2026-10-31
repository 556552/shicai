import assert from 'node:assert/strict'
import test from 'node:test'
import { jsonByteLength } from './json-stream.mjs'

// 原预算路径完整保留作参照：仅开关临时验证，不改变产品计量实现。
const measure = process.env.PERF_TEST_BASELINE
  ? async (value, options) => Buffer.byteLength(JSON.stringify(value, null, options?.space))
  : jsonByteLength

test('JSON byte counts include UTF-8, escaped content, label and restore envelope at exact boundaries', async () => {
  const backup = { label: '备份"😀', text: '中文😀\\"\n'.repeat(12_000), lone: '\ud800x\udfff', rows: [null, NaN, undefined, { omitted: undefined, kept: 0 }] }
  for (const space of [0, 2, '\t']) {
    const value = { backup }
    const expected = Buffer.byteLength(JSON.stringify(value, null, space))
    assert.equal(await measure(value, { space }), expected)
    assert.equal(await measure(value, { space, maxBytes: expected }), expected)
    assert.ok(await measure(value, { space, maxBytes: expected - 1 }) > expected - 1)
    assert.ok(expected > Buffer.byteLength(JSON.stringify(backup)))
  }
})

test('JSON byte budget stops after a bounded chunk without visiting the remaining graph', async () => {
  let trailingReads = 0
  const value = { text: '😀"\n'.repeat(200_000), get trailing() { trailingReads++; throw new Error('unused trailing payload was traversed') } }
  const bytes = await measure(value, { maxBytes: 128 })
  assert.ok(bytes > 128)
  // 可以超读一个既有块，但不能物化约2MiB完整输出，也不能访问后续属性。
  assert.ok(bytes < 512 * 1024)
  assert.equal(trailingReads, 0)
})

test('large JSON byte counting yields and obeys cancellation without traversing trailing values', async () => {
  const value = { text: '数据库性能'.repeat(100_000) }
  let yielded = false
  setImmediate(() => { yielded = true })
  assert.equal(await measure(value), Buffer.byteLength(JSON.stringify(value)))
  assert.equal(yielded, true)
  const controller = new AbortController()
  let trailingReads = 0
  const cancellation = measure({ text: value.text, get trailing() { trailingReads++; return 'unused' } }, { signal: controller.signal })
  controller.abort()
  await assert.rejects(cancellation, { name: 'AbortError' })
  assert.equal(trailingReads, 0)
  await assert.rejects(jsonByteLength(value, { signal: AbortSignal.abort() }), { name: 'AbortError' })
})