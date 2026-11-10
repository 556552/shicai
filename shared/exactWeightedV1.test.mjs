import assert from 'node:assert/strict'
import test from 'node:test'
import { createExactWeightedPool, randomBigIntBelow } from './exactWeightedV1.mjs'

function bytesFor(value) {
  return (size) => {
    let remaining = value
    const bytes = new Uint8Array(size)
    for (let index = size - 1; index >= 0; index -= 1) { bytes[index] = Number(remaining & 255n); remaining >>= 8n }
    assert.equal(remaining, 0n)
    return bytes
  }
}

test('equal subnormal and huge weights have exact equal intervals', () => {
  for (const weight of [Number.MIN_VALUE, 1e-320, 1, Number.MAX_VALUE]) {
    const pool = createExactWeightedPool([weight, weight])
    const half = pool.total() / 2n
    assert.equal(pool.pick(bytesFor(0n)), 0)
    assert.equal(pool.pick(bytesFor(half - 1n)), 0)
    assert.equal(pool.pick(bytesFor(half)), 1)
    assert.equal(pool.pick(bytesFor(pool.total() - 1n)), 1)
  }
})

test('every positive finite weight stays reachable in either candidate order', () => {
  for (const [left, right] of [[Number.MIN_VALUE, Number.MAX_VALUE], [1e-20, 1], [Number.MAX_VALUE, Number.MIN_VALUE], [1, 1e-20]]) {
    const pool = createExactWeightedPool([left, right])
    assert.equal(pool.pick(bytesFor(0n)), 0)
    assert.equal(pool.pick(bytesFor(pool.total() - 1n)), 1)
  }
})

test('integer tickets preserve weighted intervals and removal without floating cancellation', () => {
  const pool = createExactWeightedPool([1, 2, 3])
  assert.equal(pool.total(), 6n)
  assert.deepEqual(Array.from({ length: 6 }, (_, index) => pool.pick(bytesFor(BigInt(index)))), [0, 1, 1, 2, 2, 2])
  pool.remove(1)
  assert.equal(pool.total(), 4n)
  assert.deepEqual(Array.from({ length: 4 }, (_, index) => pool.pick(bytesFor(BigInt(index)))), [0, 2, 2, 2])
  const tiny = createExactWeightedPool([Number.MAX_VALUE, Number.MIN_VALUE, 0])
  tiny.remove(0)
  assert.equal(tiny.total(), 1n)
  assert.equal(tiny.pick(() => { throw new Error('one ticket needs no entropy') }), 1)
  tiny.remove(1)
  assert.throws(() => tiny.pick(bytesFor(0n)), /有效权重不足/)
})

test('rejection sampling discards excess tickets instead of folding them with modulo', () => {
  let calls = 0
  const values = [3, 2]
  assert.equal(randomBigIntBelow(3n, size => { assert.equal(size, 1); return Uint8Array.of(values[calls++]) }), 2n)
  assert.equal(calls, 2)
  assert.equal(randomBigIntBelow(256n, bytesFor(255n)), 255n)
  assert.equal(randomBigIntBelow(257n, bytesFor(256n)), 256n)
  assert.equal(randomBigIntBelow(1n, () => { throw new Error('unused') }), 0n)
  const original = Uint8Array.of(0xfd)
  assert.equal(randomBigIntBelow(3n, () => original), 1n)
  assert.equal(original[0], 0xfd)
})

test('invalid weights, byte sources and stuck randomness fail explicitly', () => {
  for (const weights of [null, [-1], [NaN], [Infinity], ['1'], Array(1)]) assert.throws(() => createExactWeightedPool(weights))
  assert.equal(createExactWeightedPool([]).total(), 0n)
  assert.throws(() => createExactWeightedPool([]).pick(bytesFor(0n)), /有效权重不足/)
  const zero = createExactWeightedPool([0, -0])
  assert.equal(zero.total(), 0n)
  assert.throws(() => zero.pick(bytesFor(0n)), /有效权重不足/)
  for (const index of [-1, 2, 0.5]) assert.throws(() => zero.remove(index), /位置无效/)
  for (const limit of [0n, -1n, 1]) assert.throws(() => randomBigIntBelow(limit, bytesFor(0n)), /上限/)
  assert.throws(() => randomBigIntBelow(2n, null), /随机字节源无效/)
  for (const value of [[0], new Uint8Array(0), new Uint8Array(2)]) assert.throws(() => randomBigIntBelow(2n, () => value), /Uint8Array/)
  let calls = 0
  assert.throws(() => randomBigIntBelow(3n, () => { calls += 1; return Uint8Array.of(255) }), /连续超出/)
  assert.equal(calls, 128)
})