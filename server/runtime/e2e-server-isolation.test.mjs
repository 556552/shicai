import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

const runner = new URL('../../scripts/run-e2e-server.mjs', import.meta.url)
const redirectedPaths = ['APP_DATA_DIR', 'BACKUP_DIR', 'SQLITE_PATH', 'AUTOMATION_BACKUP_DIR', 'AUTOMATION_IMPORT_ALLOWED_ROOTS', 'SOURCE_SNAPSHOT_DIR', 'SEARCH_MODEL_CACHE_DIR', 'CODE_REPOSITORY_ALLOWED_ROOTS', 'CLIPBOARD_HELPER_RELEASE_DIR']

async function fixture(t, mode) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'e2e-runner-contract-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(path.join(root, 'scripts'))
  await mkdir(path.join(root, 'server'))
  await copyFile(runner, path.join(root, 'scripts/run-e2e-server.mjs'))
  const inherited = path.join(root, 'existing-user-data')
  await mkdir(inherited)
  const sentinel = path.join(inherited, 'keep.txt')
  await writeFile(sentinel, 'untouched user fixture')
  // 使用替身服务执行真实启动器，证明环境及进程生命周期，不启动业务库或监听端口。
  await writeFile(path.join(root, 'server/lan-server.mjs'), `
    import { access, mkdir, writeFile } from 'node:fs/promises'
    import path from 'node:path'
    await mkdir(process.env.APP_DATA_DIR, { recursive: true })
    await writeFile(path.join(process.env.APP_DATA_DIR, 'running'), 'test')
    console.log(JSON.stringify(Object.fromEntries(${JSON.stringify([...redirectedPaths, 'APP_RESOURCE_ROOT', 'APP_STATIC_DIR', 'MOBILE_HOST', 'MOBILE_PORT', 'DB_DRIVER', 'DB_PASSWORD_FILE', 'LOCAL_DESKTOP', 'RTS_GRAPH_ENGINE', 'SEARCH_ALLOW_MODEL_DOWNLOAD', 'OPS_ALERT_WEBHOOK_URL', 'APP_UPDATE_MANIFEST_URL'])}.map(key => [key, process.env[key]]))))
    if (${JSON.stringify(mode)} === 'startup-signal') {
      setInterval(() => {}, 1000)
      await new Promise(() => {})
    }
    if (${JSON.stringify(mode)} === 'fail') throw new Error('fixture startup failure')
    if (${JSON.stringify(mode)} === 'signal') {
      const timer = setInterval(() => {}, 1000)
      process.once('SIGTERM', async () => {
        await access(path.join(process.env.APP_DATA_DIR, 'running'))
        console.log('service stopped before cleanup')
        clearInterval(timer)
      })
    }
  `)
  const env = { ...process.env, APP_RESOURCE_ROOT: inherited, APP_STATIC_DIR: inherited, MOBILE_HOST: '0.0.0.0', DB_PASSWORD_FILE: sentinel,
    LOCAL_DESKTOP: '1', RTS_GRAPH_ENGINE: 'neo4j', SEARCH_ALLOW_MODEL_DOWNLOAD: '1',
    OPS_ALERT_WEBHOOK_URL: 'https://example.invalid/production', APP_UPDATE_MANIFEST_URL: 'https://example.invalid/production',
    ...Object.fromEntries(redirectedPaths.map((key) => [key, inherited])) }
  const child = spawn(process.execPath, [path.join(root, 'scripts/run-e2e-server.mjs'), '14991'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  const closed = once(child, 'close')
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) { child.kill('SIGTERM'); await closed } })
  let stdout = '', stderr = ''
  let resolveReady
  const ready = new Promise((resolve) => { resolveReady = resolve })
  child.stdout.on('data', (chunk) => {
    stdout += chunk
    if (stdout.includes('\n')) resolveReady(JSON.parse(stdout.split('\n')[0]))
  })
  child.stderr.on('data', (chunk) => { stderr += chunk })
  const serviceEnv = await Promise.race([ready, closed.then(() => { throw new Error(`fixture exited before readiness: ${stderr}`) })])
  return { root, inherited, sentinel, child, closed, serviceEnv, stdout: () => stdout }
}

function assertIsolation({ root, inherited, serviceEnv }) {
  assert.notEqual(serviceEnv.APP_DATA_DIR, inherited, 'E2E must never inherit the user data directory')
  const temporaryRoot = path.dirname(serviceEnv.APP_DATA_DIR)
  for (const key of redirectedPaths) {
    const relative = path.relative(temporaryRoot, serviceEnv[key])
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), `${key} must remain inside its fresh test directory`)
  }
  assert.equal(serviceEnv.MOBILE_HOST, '127.0.0.1')
  assert.equal(serviceEnv.MOBILE_PORT, '14991')
  assert.equal(serviceEnv.DB_DRIVER, 'sqlite')
  assert.equal(serviceEnv.APP_RESOURCE_ROOT, root)
  assert.equal(serviceEnv.APP_STATIC_DIR, path.join(root, 'dist'))
  assert.ok(!serviceEnv.DB_PASSWORD_FILE)
  assert.equal(serviceEnv.LOCAL_DESKTOP, '0')
  assert.equal(serviceEnv.RTS_GRAPH_ENGINE, 'sql')
  assert.equal(serviceEnv.SEARCH_ALLOW_MODEL_DOWNLOAD, '0')
  assert.ok(!serviceEnv.OPS_ALERT_WEBHOOK_URL)
  assert.ok(!serviceEnv.APP_UPDATE_MANIFEST_URL)
  return temporaryRoot
}

for (const mode of ['normal', 'fail', 'signal', 'startup-signal']) {
  test(`E2E runner isolates inherited paths and cleans only after ${mode} service exit`, { timeout: 15_000 }, async (t) => {
    const run = await fixture(t, mode)
    const temporaryRoot = assertIsolation(run)
    if (mode.endsWith('signal')) run.child.kill('SIGTERM')
    const [code, signal] = await run.closed
    assert.equal(code, mode === 'fail' ? 1 : mode === 'startup-signal' ? 143 : 0)
    assert.equal(signal, null)
    if (mode === 'signal') assert.match(run.stdout(), /service stopped before cleanup/)
    await assert.rejects(access(temporaryRoot), { code: 'ENOENT' })
    assert.equal(await readFile(run.sentinel, 'utf8'), 'untouched user fixture')
    await assert.rejects(access(path.join(run.inherited, 'running')), { code: 'ENOENT' })
  })
}