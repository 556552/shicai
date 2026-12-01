import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync, copyFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const script = (name) => path.join(projectRoot, 'scripts', name)
const run = (command, args, options = {}) => spawnSync(command, args, { encoding: 'utf8', ...options })
function temporary(t) {
  const directory = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'shicai-release-safety-')))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}
function executable(file, text) { writeFileSync(file, text, { mode: 0o755 }) }

test('deployment synchronization preserves the held operations lock', (t) => {
  if (run('python3', ['--version']).status !== 0 || run('rsync', ['--version']).status !== 0) return t.skip('requires Python and rsync')
  const root = temporary(t)
  const app = path.join(root, 'app'); const staging = path.join(root, 'staging')
  mkdirSync(app); mkdirSync(staging)
  const resolved = run('bash', ['-c', '. "$1"; ops_lock_file', 'lock-test', script('cloud-ops-lock.sh')], {
    env: { ...process.env, APP_DIR: app, OPS_LOCK_FILE: '' },
  })
  assert.equal(resolved.status, 0, resolved.stderr)
  const result = run('python3', ['-c', `
import fcntl, pathlib, subprocess, sys
lock, app, staging = map(pathlib.Path, sys.argv[1:])
with lock.open('w') as first:
    fcntl.flock(first, fcntl.LOCK_EX | fcntl.LOCK_NB)
    subprocess.run(['rsync', '-a', '--delete', '--exclude', '.env', '--exclude', 'server-data/', str(staging)+'/', str(app)+'/'], check=True)
    assert lock.exists(), 'publication deleted the active lock'
    with lock.open('w') as second:
        try: fcntl.flock(second, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError: pass
        else: raise AssertionError('another operation acquired the active lock')
`, resolved.stdout, app, staging])
  assert.equal(result.status, 0, result.stderr)
  for (const file of ['cloud-deploy.sh', 'cloud-rollback.sh']) {
    assert.match(readFileSync(script(file), 'utf8'), /lock_file=\\\$\(ops_lock_file\)/)
  }
})

test('new operations interlock with legacy backup locks across publication', (t) => {
  if (process.platform === 'win32' || run('python3', ['--version']).status !== 0 || run('rsync', ['--version']).status !== 0) return t.skip('requires POSIX, Python and rsync')
  const root = temporary(t); const app = path.join(root, 'app'); const staging = path.join(root, 'staging'); const bin = path.join(root, 'bin')
  for (const directory of [app, staging, bin]) mkdirSync(directory)
  // Exercise real OS flock semantics on macOS too; the shell retains the inherited file descriptor.
  executable(path.join(bin, 'flock'), '#!/usr/bin/env python3\nimport fcntl, sys\ntry: fcntl.flock(int(sys.argv[-1]), fcntl.LOCK_EX | fcntl.LOCK_NB)\nexcept BlockingIOError: sys.exit(1)\n')
  const check = path.join(root, 'check.py')
  writeFileSync(check, `
import fcntl, pathlib, subprocess, sys
app, staging = map(pathlib.Path, sys.argv[1:])
legacy = app / '.ops.lock'
inode = legacy.stat().st_ino
subprocess.run(['rsync', '-a', '--delete', '--exclude', '.ops.lock', '--exclude', '.ops.lock.holding/', str(staging)+'/', str(app)+'/'], check=True)
assert legacy.stat().st_ino == inode
with legacy.open('w') as old_backup:
    try: fcntl.flock(old_backup, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError: pass
    else: raise AssertionError('legacy backup bypassed the current publication lock')
`)
  const environment = { ...process.env, PATH: `${bin}:${process.env.PATH}`, APP_DIR: app, OPS_LOCK_FILE: '', OPS_LOCK_HELD: '', OPS_LOCK_DIR: '', OPS_LEGACY_LOCK_DIR: '' }
  const heldByNew = run('bash', ['-c', '. "$1"; acquire_ops_lock || exit; python3 "$2" "$APP_DIR" "$3"', 'lock-test', script('cloud-ops-lock.sh'), check, staging], { env: environment })
  assert.equal(heldByNew.status, 0, heldByNew.stderr)
  const heldByOld = run('python3', ['-c', `
import fcntl, pathlib, subprocess, sys
with (pathlib.Path(sys.argv[1]) / '.ops.lock').open('w') as legacy:
    fcntl.flock(legacy, fcntl.LOCK_EX | fcntl.LOCK_NB)
    result = subprocess.run(['bash', '-c', '. "$1"; acquire_ops_lock', 'lock-test', sys.argv[2]], capture_output=True, text=True)
    assert result.returncode != 0, 'current operation bypassed an active legacy backup'
`, app, script('cloud-ops-lock.sh')], { env: environment })
  assert.equal(heldByOld.status, 0, heldByOld.stderr)
  for (const name of ['cloud-deploy.sh', 'cloud-rollback.sh']) {
    const source = readFileSync(script(name), 'utf8')
    assert.match(source, /acquire_legacy_ops_lock;/)
    for (const command of source.matchAll(/rsync -a --delete[^;]+/g)) assert.match(command[0], /--exclude '\.ops.lock' --exclude '\.ops.lock.holding\/'/)
  }
})

test('custom operations locks cannot live inside the deployment tree or follow symlinks', (t) => {
  if (process.platform === 'win32') return t.skip('requires POSIX paths')
  const root = temporary(t); const app = path.join(root, 'app'); mkdirSync(app)
  const alias = path.join(root, 'alias'); symlinkSync(app, alias)
  const link = path.join(root, 'lock-link'); symlinkSync(path.join(app, '.ops.lock'), link)
  for (const lock of [path.join(app, '.ops.lock'), path.join(alias, '.ops.lock'), link]) {
    const result = run('bash', ['-c', '. "$1"; ops_lock_file', 'lock-test', script('cloud-ops-lock.sh')], {
      env: { ...process.env, APP_DIR: app, OPS_LOCK_FILE: lock },
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /OPS_LOCK_FILE/)
  }
})

test('deployment errors inside remote functions still execute rollback when cleanup fails', () => {
  const source = readFileSync(script('cloud-deploy.sh'), 'utf8')
  const handler = source.slice(source.indexOf('rollback() {'), source.indexOf('\ndecode_base64_value()'))
  const result = run('bash', ['-c', `${source.split('\n')[1]}
SWITCHED=1
AUTO_ROLLBACK=1
ROLLBACK_DIR=fixture
APP_DIR=fixture
COMPOSE_PROJECT=fixture
REMOTE_COMPOSE=''
cleanup_local() { echo cleanup-attempted; return 9; }
remote() { if [[ "$1" == fail ]]; then return 7; fi; echo recovery-attempted; }
${handler}
remote fail
`])
  assert.equal(result.status, 7, result.stderr)
  assert.match(result.stdout, /cleanup-attempted/)
  assert.match(result.stdout, /recovery-attempted/)
  assert.match(result.stderr, /部署失败，开始回滚/)
})

test('remote deployment lock keeper exits after its owning process ends', (t) => {
  const root = temporary(t)
  const marker = path.join(root, 'parent-ended')
  const result = run('bash', ['-c', '. "$1"; (sleep 0.1; touch "$2") & owner=$!; hold_ops_lock_for_parent "$owner"; test -f "$2"',
    'lock-keeper-test', script('cloud-ops-lock.sh'), marker], { timeout: 3000 })
  assert.equal(result.status, 0, result.stderr)
  assert.match(readFileSync(script('cloud-deploy.sh'), 'utf8'), /hold_ops_lock_for_parent/)
})

for (const failRecovery of [false, true]) test(`failed rollback health check ${failRecovery ? 'reports a failed restore without restarting from the wrong directory' : 'restores the preceding release and retains failure status'}`, (t) => {
  if (process.platform === 'win32' || run('rsync', ['--version']).status !== 0) return t.skip('requires POSIX and rsync')
  const root = temporary(t); const bin = path.join(root, 'bin'); mkdirSync(bin)
  const app = path.join(root, 'app'); const target = path.join(root, 'app.prev-fixture')
  for (const directory of [app, target]) {
    mkdirSync(directory); writeFileSync(path.join(directory, 'docker-compose.yml'), 'services: {}')
    writeFileSync(path.join(directory, '.release.env'), 'APP_IMAGE=fixture\nAPP_RELEASE_SHA=fixture\n')
  }
  writeFileSync(path.join(app, 'version'), 'current-good')
  writeFileSync(path.join(target, 'version'), 'rollback-unhealthy')
  // Run the real orchestrator against local command doubles; no SSH or Docker access occurs.
  executable(path.join(bin, 'ssh'), '#!/usr/bin/env bash\nexec bash -c "${!#}"\n')
  executable(path.join(bin, 'flock'), '#!/usr/bin/env bash\nexit 0\n')
  executable(path.join(bin, 'docker'), '#!/usr/bin/env bash\nprintf "%s\\n" "$*" >> "$FIXTURE_DOCKER_LOG"\ncase "$*" in *"exec -T app node"*) exit 1;; esac\nexit 0\n')
  if (failRecovery) executable(path.join(bin, 'rsync'), '#!/usr/bin/env bash\ncase "${@: -2:1}" in */app.prev-manual-*/) exit 9;; esac\ncommand -p rsync "$@"\n')
  const dockerLog = path.join(root, 'docker.log')
  const knownHosts = path.join(root, 'known_hosts'); writeFileSync(knownHosts, 'fixture')
  const result = run('bash', [script('cloud-rollback.sh')], { env: {
    ...process.env, PATH: `${bin}:${process.env.PATH}`, CLOUD_HOST: 'fixture', CLOUD_USER: 'fixture', CLOUD_SSH_KEY: knownHosts,
    CLOUD_KNOWN_HOSTS_FILE: knownHosts, REMOTE_ROOT: root, APP_DIR: app, OPS_LOCK_FILE: '',
    ROLLBACK_RELEASE: 'app.prev-fixture', HEALTH_RETRIES: '1', HEALTH_CHECK_MAX_SECONDS: '90',
    FIXTURE_DOCKER_LOG: dockerLog,
  } })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /回滚版本健康检查失败/)
  assert.match(result.stderr, /回滚失败，恢复回滚前版本/)
  if (failRecovery) {
    assert.match(result.stderr, /恢复回滚前版本失败，请人工检查/)
    assert.doesNotMatch(readFileSync(dockerLog, 'utf8'), /up -d --no-build app caddy/)
  } else {
    assert.equal(readFileSync(path.join(app, 'version'), 'utf8'), 'current-good')
  }
})

test('release source gate rejects unpushed and wrong-branch commits, supports configured origin', (t) => {
  const root = temporary(t); const local = path.join(root, 'local'); const remote = path.join(root, 'remote.git')
  const git = (...args) => {
    const result = run('git', args, { cwd: root, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  }
  git('init', '--bare', remote); git('init', '-b', 'main', local)
  git('-C', local, 'config', 'user.name', 'Release safety test'); git('-C', local, 'config', 'user.email', 'test@example.invalid')
  git('-C', local, 'config', 'commit.gpgsign', 'false')
  git('-C', local, 'commit', '--allow-empty', '-m', 'first')
  git('-C', local, 'remote', 'add', 'origin', remote); git('-C', local, 'push', 'origin', 'main')
  const gate = (environment = {}) => run('bash', [script('check-deploy-source.sh'), local, git('-C', local, 'rev-parse', 'HEAD')], {
    env: { ...process.env, DEPLOY_REMOTE: 'origin', DEPLOY_BRANCH: 'main', ...environment },
  })
  assert.equal(gate().status, 0)
  git('-C', local, 'switch', '-c', 'release')
  assert.notEqual(gate().status, 0)
  git('-C', local, 'remote', 'rename', 'origin', 'upstream'); git('-C', local, 'push', 'upstream', 'release')
  assert.equal(gate({ DEPLOY_REMOTE: 'upstream', DEPLOY_BRANCH: 'release' }).status, 0)
  git('-C', local, 'commit', '--allow-empty', '-m', 'not-pushed')
  assert.notEqual(gate({ DEPLOY_REMOTE: 'upstream', DEPLOY_BRANCH: 'release' }).status, 0)
})

test('backup schedule and alerts share the deployment interval with explicit overrides', (t) => {
  const app = temporary(t); writeFileSync(path.join(app, '.env'), 'BACKUP_INTERVAL_DAYS=7\n')
  const environment = { ...process.env, APP_DIR: app, BACKUP_INTERVAL_DAYS: '', OPS_BACKUP_GRACE_HOURS: '', OPS_BACKUP_MAX_AGE_HOURS: '' }
  const interval = run('bash', ['-c', '. "$1"; backup_interval_days', 'policy-test', script('cloud-backup-policy.sh')], { env: environment })
  assert.equal(interval.status, 0, interval.stderr); assert.equal(interval.stdout, '7')
  const configURL = pathToFileURL(path.join(projectRoot, 'server/runtime/config.mjs')).href
  const age = (extra) => run(process.execPath, ['--input-type=module', '-e', `const config = await import(${JSON.stringify(configURL)}); console.log(config.OPS_BACKUP_MAX_AGE_HOURS)`], {
    env: { ...environment, ...extra },
  })
  assert.equal(age({}).stdout.trim(), '360')
  assert.equal(age({ BACKUP_INTERVAL_DAYS: interval.stdout, OPS_BACKUP_GRACE_HOURS: '3' }).stdout.trim(), '171')
  assert.equal(age({ BACKUP_INTERVAL_DAYS: interval.stdout, OPS_BACKUP_MAX_AGE_HOURS: '48' }).stdout.trim(), '48')
})

test('sidecar rejects a runtime for another architecture before writing resources', () => {
  const arch = process.arch === 'arm64' ? 'x86_64' : 'aarch64'
  const platform = process.platform === 'darwin' ? 'apple-darwin' : process.platform === 'win32' ? 'pc-windows-msvc' : 'unknown-linux-gnu'
  const result = run(process.execPath, [script('prepare-desktop-sidecar.mjs'), `${arch}-${platform}`], {
    env: { ...process.env, TAURI_TARGET_TRIPLE: '' },
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Node 运行时 .* 与目标 .* 不一致/)
})

test('installed backup cron follows current shared configuration while retaining explicit overrides', (t) => {
  if (process.platform === 'win32') return t.skip('requires POSIX shell')
  const root = temporary(t); const app = path.join(root, 'app'); const bin = path.join(root, 'bin')
  mkdirSync(path.join(app, 'scripts'), { recursive: true }); mkdirSync(bin)
  for (const file of ['cloud-scheduled-backup.sh', 'cloud-backup-policy.sh', 'cloud-ops-lock.sh']) copyFileSync(script(file), path.join(app, 'scripts', file))
  writeFileSync(path.join(app, 'scripts/cloud-full-backup.sh'), '. "$(dirname "$0")/cloud-ops-lock.sh"\ntrap release_ops_lock EXIT\nprintf "%s|%s\\n" "$BACKUP_INTERVAL_DAYS" "$(ops_lock_file)"')
  executable(path.join(bin, 'crontab'), '#!/usr/bin/env bash\nif [[ "$1" == "-l" ]]; then exit 0; fi\ncp "$1" "$FIXTURE_CRONTAB"\n')
  const cronFile = path.join(root, 'crontab'); const log = path.join(root, 'backup.log')
  const configuredLock = path.join(root, 'configured.lock'); const explicitLock = path.join(root, 'explicit lock')
  const environment = { ...process.env, PATH: `${bin}:${process.env.PATH}`, APP_DIR: app, BACKUP_DIR: root,
    FIXTURE_CRONTAB: cronFile, BACKUP_CRON_LOG: log, RESTORE_DRILL_CRON_SCHEDULE: 'disabled', OPS_LOCK_HELD: '', OPS_LOCK_DIR: '' }
  for (const explicit of [false, true]) {
    writeFileSync(path.join(app, '.env'), 'BACKUP_INTERVAL_DAYS=7\n')
    const installed = run('bash', [script('cloud-install-backup-cron.sh')], { env: { ...environment,
      BACKUP_INTERVAL_DAYS: explicit ? '3' : '', OPS_LOCK_FILE: explicit ? explicitLock : '',
    } })
    assert.equal(installed.status, 0, installed.stderr)
    writeFileSync(path.join(app, '.env'), `BACKUP_INTERVAL_DAYS=9\nOPS_LOCK_FILE='${configuredLock}'\n`)
    writeFileSync(log, '')
    const command = readFileSync(cronFile, 'utf8').trim().split(/\s+/).slice(5).join(' ')
    const executed = run('bash', ['-c', command], { env: { ...environment, BACKUP_INTERVAL_DAYS: '', OPS_LOCK_FILE: '' } })
    assert.equal(executed.status, 0, executed.stderr + readFileSync(log, 'utf8'))
    assert.equal(readFileSync(log, 'utf8').trim(), `${explicit ? 3 : 9}|${explicit ? explicitLock : configuredLock}`)
  }
})