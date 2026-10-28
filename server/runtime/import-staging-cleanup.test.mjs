import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { setTimeout as delay, setImmediate as nextTurn } from 'node:timers/promises'
// 固定测试预算，避免维护机的合法并发配置改变资源断言；导入后立即恢复环境。
const cleanupStagingDirectories = await (async () => {
  const previous = process.env.IMPORT_STAGING_CLEANUP_CONCURRENCY
  process.env.IMPORT_STAGING_CLEANUP_CONCURRENCY = '2'
  try { return (await import('./import-staging-cleanup.mjs')).cleanupStagingDirectories } finally {
    if (previous === undefined) delete process.env.IMPORT_STAGING_CLEANUP_CONCURRENCY
    else process.env.IMPORT_STAGING_CLEANUP_CONCURRENCY = previous
  }
})()

const source = await fs.readFile(new URL('./import-staging.mjs', import.meta.url), 'utf8')
const NOW = Date.UTC(2026, 9, 28, 12)
const TTL = 60_000
const DEADLINE = NOW - TTL
const OLD = DEADLINE - TTL

function extractedFunction(name, next) {
  const start = source.indexOf(`async function ${name}(`)
  return start < 0 ? '' : source.slice(start, source.indexOf(`\nasync function ${next}(`, start)).trim()
}

// 中文注释：隔离数据库依赖，直接执行生产清理入口；旧版入口也可运行同一资源回归。
function cleanup(directory, protectedNames = [], cleanupPending = async () => {}, cleanupPrepared = async () => {}) {
  const previousScan = extractedFunction('newestPathMtimeMs', 'directorySize')
  const context = {
    mkdir: fs.mkdir, readdir: fs.readdir, stat: fs.stat, rm: fs.rm, path,
    importStagingDir: directory, IMPORT_STAGING_TTL_MS: TTL, Date: { now: () => NOW },
    safePathSegment: (value) => value,
    withConfiguredConn: (task) => task({ query: async () => [protectedNames.map((session_key) => ({ session_key }))] }),
    cleanupPendingImportStaging: cleanupPending,
    cleanupPreparedImports: cleanupPrepared,
    cleanupStagingDirectories,
    newestPathMtimeMs: previousScan ? new Function('stat', 'readdir', 'path', `return (${previousScan})`)(fs.stat, fs.readdir, path) : undefined,
    errorMessage: (error) => error.message,
  }
  return new Function(...Object.keys(context), `return (${extractedFunction('cleanupExpiredImportStaging', 'cleanupPendingImportStaging')})`)(...Object.values(context))()
}

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(tmpdir(), 'staging-cleanup-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  return directory
}

async function setTime(target, value) {
  await fs.utimes(target, new Date(value), new Date(value))
}

function measureFs(t) {
  const originalStat = fs.stat
  const originalReaddir = fs.readdir
  const counters = { stats: 0, reads: 0, active: 0, peak: 0 }
  fs.stat = async (...args) => {
    counters.stats += 1
    counters.active += 1
    counters.peak = Math.max(counters.peak, counters.active)
    try { await nextTurn(); return await originalStat(...args) } finally { counters.active -= 1 }
  }
  fs.readdir = (...args) => { counters.reads += 1; return originalReaddir(...args) }
  syncBuiltinESMExports()
  t.after(() => { fs.stat = originalStat; fs.readdir = originalReaddir; syncBuiltinESMExports() })
  return counters
}

test('preserves protected sessions, recent descendants and the expiry boundary while removing expired trees', async (t) => {
  const root = await fixture(t)
  for (const name of ['protected', 'expired', 'recent-child', 'recent-root', 'boundary', 'unreadable']) {
    const directory = path.join(root, name)
    await fs.mkdir(path.join(directory, 'nested'), { recursive: true })
    const file = path.join(directory, 'nested', 'asset')
    await fs.writeFile(file, 'asset')
    await setTime(file, name === 'recent-child' ? NOW : OLD)
    await setTime(path.join(directory, 'nested'), OLD)
    await setTime(directory, name === 'recent-root' ? NOW : name === 'boundary' ? DEADLINE : OLD)
  }
  await fs.symlink(path.join(root, 'missing'), path.join(root, 'unreadable', 'broken'))
  await setTime(path.join(root, 'unreadable'), OLD)
  await fs.writeFile(path.join(root, 'loose-file'), 'outside a session')
  const calls = []
  let prepared = 0
  await cleanup(root, ['protected'], async (directory, deadline, sessionKey) => {
    calls.push([directory, deadline, sessionKey])
  }, async () => { prepared += 1 })
  assert.deepEqual(calls, [[path.join(root, 'protected'), DEADLINE, 'protected']])
  assert.deepEqual((await fs.readdir(root)).sort(), ['boundary', 'loose-file', 'protected', 'recent-child', 'recent-root', 'unreadable'])
  assert.equal(prepared, 1)
})

test('does not scan child trees when the session directory is still recent', async (t) => {
  const root = await fixture(t)
  for (let session = 0; session < 4; session += 1) {
    const directory = path.join(root, `session-${session}`)
    await fs.mkdir(directory)
    for (let file = 0; file < 20; file += 1) await fs.writeFile(path.join(directory, `${file}`), 'asset')
    await setTime(directory, NOW)
  }
  const counts = measureFs(t)
  await cleanup(root)
  assert.equal(counts.stats, 4)
  assert.equal(counts.reads, 1)
  assert.ok(counts.peak <= 2, `stat concurrency ${counts.peak}`)
})

test('stops scanning siblings as soon as a recent child keeps the old directory alive', async (t) => {
  const root = await fixture(t)
  const directory = path.join(root, 'session')
  await fs.mkdir(directory)
  for (let file = 0; file < 20; file += 1) {
    const target = path.join(directory, `${file}`)
    await fs.writeFile(target, 'asset')
    await setTime(target, OLD)
  }
  const [first] = await fs.readdir(directory)
  await setTime(path.join(directory, first), DEADLINE)
  await setTime(directory, OLD)
  const counts = measureFs(t)
  await cleanup(root)
  assert.equal(counts.stats, 2)
  assert.equal(counts.reads, 2)
  assert.equal((await fs.readdir(directory)).length, 20)
})

test('bounds old-tree traversal concurrency rather than expanding all siblings together', async (t) => {
  const root = await fixture(t)
  for (let session = 0; session < 4; session += 1) {
    const directory = path.join(root, `session-${session}`)
    await fs.mkdir(directory)
    for (let file = 0; file < 12; file += 1) {
      const target = path.join(directory, `${file}`)
      await fs.writeFile(target, 'asset')
      await setTime(target, OLD)
    }
    await setTime(directory, OLD)
  }
  const counts = measureFs(t)
  await cleanup(root)
  assert.ok(counts.peak <= 2, `stat concurrency ${counts.peak}`)
  assert.deepEqual(await fs.readdir(root), [])
})

test('bounds slow pending cleanup and isolates failures before prepared-import cleanup', async (t) => {
  const root = await fixture(t)
  const names = Array.from({ length: 12 }, (_, index) => `protected-${index}`)
  for (const name of names) await fs.mkdir(path.join(root, name))
  let active = 0
  let peak = 0
  let completed = 0
  let prepared = 0
  await cleanup(root, names, async (_directory, _deadline, sessionKey) => {
    active += 1
    peak = Math.max(peak, active)
    try { await delay(3); if (sessionKey === names[0]) throw new Error('one session failed'); completed += 1 } finally { active -= 1 }
  }, async () => { assert.equal(active, 0); prepared += 1 })
  assert.ok(peak <= 2, `pending cleanup concurrency ${peak}`)
  assert.equal(completed, names.length - 1)
  assert.equal(prepared, 1)
  assert.equal((await fs.readdir(root)).length, names.length)
})

test('still runs prepared-import cleanup if the staging directory cannot be scanned', async (t) => {
  const root = await fixture(t)
  const target = path.join(root, 'file')
  await fs.writeFile(target, 'not a directory')
  let prepared = 0
  await cleanup(target, [], async () => {}, async () => { prepared += 1 })
  assert.equal(prepared, 1)
})

test('honors a configured cleanup concurrency without exceeding its upper bound', async (t) => {
  const root = await fixture(t)
  const names = Array.from({ length: 10 }, (_, index) => `protected-${index}`)
  for (const name of names) await fs.mkdir(path.join(root, name))
  const previous = process.env.IMPORT_STAGING_CLEANUP_CONCURRENCY
  t.after(() => {
    if (previous === undefined) delete process.env.IMPORT_STAGING_CLEANUP_CONCURRENCY
    else process.env.IMPORT_STAGING_CLEANUP_CONCURRENCY = previous
  })
  process.env.IMPORT_STAGING_CLEANUP_CONCURRENCY = '3'
  const configured = await import('./import-staging-cleanup.mjs?concurrency=3')
  let active = 0
  let peak = 0
  await configured.cleanupStagingDirectories({
    directory: root, protectedSessionDirs: new Set(names), deadline: DEADLINE,
    cleanupPending: async () => { active += 1; peak = Math.max(peak, active); await delay(3); active -= 1 },
  })
  assert.equal(peak, 3)
})