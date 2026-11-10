import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import test from 'node:test'
import { createSeededBytesV2, createSeededRandomV2 } from './seededRandomV2.mjs'
import { createSeededRandom } from './seededRandom.mjs'

function reference(seed, blocks) {
  const key = createHash('sha256').update(Buffer.from(seed, 'utf16le')).digest()
  return Buffer.concat(Array.from({ length: blocks }, (_, index) => {
    const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(index))
    return createHmac('sha256', key).update('weighted-seeded-v2:').update(counter).digest()
  }))
}

test('seeded v2 matches independent Node HMAC across refills and arbitrary text code units', () => {
  for (const seed of ['', '公平随机', '😀', '\ud800', '\ud801', 'a\0', 'x'.repeat(4096)]) {
    const source = createSeededBytesV2(seed)
    const actual = Buffer.concat([source(1), source(31), source(33), source(0), source(95)])
    assert.deepEqual(actual, reference(seed, 5))
  }
})

test('v2 distinguishes known legacy collisions, zero-padded keys and lone surrogates', () => {
  assert.equal(createSeededRandom('costarring')(), createSeededRandom('liquid')())
  for (const [left, right] of [['costarring', 'liquid'], ['a', 'a\0'], ['\ud800', '\ud801']]) {
    assert.notDeepEqual(createSeededBytesV2(left)(64), createSeededBytesV2(right)(64))
  }
})

test('v2 uses 53-bit floats from the same stream and rejects invalid byte requests', () => {
  const source = createSeededRandomV2('stable-reference')
  const expected = reference('stable-reference', 1)
  assert.equal(source(), ((expected.readUInt32BE(0) >>> 11) * 2 ** 32 + expected.readUInt32BE(4)) / 2 ** 53)
  assert.deepEqual(Buffer.from(source.bytes(24)), expected.subarray(8))
  for (const length of [-1, 1.5, NaN, 65537]) assert.throws(() => source.bytes(length))
  assert.throws(() => createSeededBytesV2(null))
})