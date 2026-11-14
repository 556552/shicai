import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const source = await readFile(new URL('./test-import-soak.mjs', import.meta.url), 'utf8')
const start = source.indexOf('async function openFileCount(')
const end = source.indexOf('\nfunction commandOutput(', start)
assert.ok(start >= 0 && end > start)
const makeCounter = new Function('commandOutput', `${source.slice(start, end)}; return openFileCount`)

function lsofSnapshot(numericCount, mappingCount) {
  const fields = ['p123', 'fcwd', ...Array(mappingCount).fill('ftxt'),
    ...Array.from({ length: numericCount }, (_, index) => `f${index}`)]
  const rows = ['COMMAND PID USER FD TYPE NAME', 'node 123 user cwd DIR /',
    ...Array.from({ length: mappingCount }, (_, index) => `node 123 user txt REG /lib${index}`),
    ...Array.from({ length: numericCount }, (_, index) => `node 123 user ${index}u REG /fd${index}`)]
  return async (command, args) => {
    assert.equal(command, 'lsof')
    assert.equal(args[args.indexOf('-p') + 1], '123')
    if (args.includes('-F')) assert.equal(args[args.indexOf('-F') + 1], 'f')
    return (args.includes('-F') ? fields : rows).join('\n') + '\n'
  }
}

test('soak counts numeric descriptors without cwd or lazy native library mappings', async () => {
  // 实际两端快照含 34/38 个数字 FD、4/9 个 txt 映射；旧行数算法误报增长 9。
  const before = await makeCounter(lsofSnapshot(34, 4))(123)
  const after = await makeCounter(lsofSnapshot(38, 9))(123)
  assert.equal(before, 34)
  assert.equal(after, 38)
  assert.equal(after - before, 4)
})

test('soak retains the descriptor growth signal when handles really accumulate', async () => {
  const before = await makeCounter(lsofSnapshot(34, 4))(123)
  const after = await makeCounter(lsofSnapshot(43, 4))(123)
  assert.equal(after - before, 9)
  assert.ok(after - before > 8)
})

test('soak reports unavailable descriptor metrics explicitly', async () => {
  const counter = makeCounter(async () => { throw new Error('lsof unavailable') })
  assert.equal(await counter(123), null)
})