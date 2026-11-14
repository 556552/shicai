import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, appendFile, chmod, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, it } from 'node:test'

const execFileAsync = promisify(execFile)
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const fullBackupScript = path.join(projectRoot, 'scripts', 'cloud-full-backup.sh')
const scheduledBackupScript = path.join(projectRoot, 'scripts', 'cloud-scheduled-backup.sh')
const safeDeleteMediaScript = path.join(projectRoot, 'scripts', 'cloud-safe-delete-media.sh')
const verifyScript = path.join(projectRoot, 'scripts', 'cloud-verify-backup.sh')
const restoreDrillScript = path.join(projectRoot, 'scripts', 'cloud-restore-drill.sh')
const temporaryRoots = []

async function temporaryRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'random-token-studio-ops-test-'))
  temporaryRoots.push(root)
  return root
}

async function createValidArchive(
  root,
  name = 'backup.tar.gz',
  sql = 'CREATE TABLE example (id INT);\n',
) {
  const sourceRoot = path.join(root, `${name}.source`)
  const payload = path.join(sourceRoot, 'payload')
  const serverData = path.join(sourceRoot, 'server-data')
  await mkdir(payload, { recursive: true })
  await mkdir(serverData, { recursive: true })
  await writeFile(path.join(payload, 'random_token_studio.sql.gz'), gzipSync(sql))
  await writeFile(path.join(serverData, 'value.txt'), 'data\n')
  await execFileAsync('tar', ['-czf', path.join(payload, 'server-data.tgz'), '-C', sourceRoot, 'server-data'])
  await writeFile(path.join(payload, 'manifest.txt'), 'created_at=test\n')
  const archive = path.join(root, name)
  await execFileAsync('tar', ['-czf', archive, '-C', payload, '.'])
  return archive
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

async function writeArchiveChecksum(archive) {
  await writeFile(`${archive}.sha256`, `${sha256(await readFile(archive))}  ${path.basename(archive)}\n`)
}

function writeTarField(header, offset, length, value) {
  Buffer.from(value).copy(header, offset, 0, length)
}

function tarOctal(value, length) {
  return `${value.toString(8).padStart(length - 1, '0')}\0`
}

function createTarGzip(entries) {
  const chunks = []
  for (const entry of entries) {
    const content = Buffer.isBuffer(entry.content)
      ? entry.content
      : Buffer.from(entry.content ?? '')
    const type = entry.type ?? '0'
    const size = type === '0' ? content.length : 0
    const header = Buffer.alloc(512)
    writeTarField(header, 0, 100, entry.name)
    writeTarField(header, 100, 8, tarOctal(type === '5' ? 0o755 : 0o644, 8))
    writeTarField(header, 108, 8, tarOctal(0, 8))
    writeTarField(header, 116, 8, tarOctal(0, 8))
    writeTarField(header, 124, 12, tarOctal(size, 12))
    writeTarField(header, 136, 12, tarOctal(0, 12))
    header.fill(0x20, 148, 156)
    writeTarField(header, 156, 1, type)
    writeTarField(header, 157, 100, entry.linkName ?? '')
    writeTarField(header, 257, 6, 'ustar\0')
    writeTarField(header, 263, 2, '00')
    const checksum = header.reduce((total, byte) => total + byte, 0)
    writeTarField(header, 148, 8, `${checksum.toString(8).padStart(6, '0')}\0 `)
    chunks.push(header)
    if (size > 0) {
      chunks.push(content)
      const padding = (512 - (size % 512)) % 512
      if (padding > 0) chunks.push(Buffer.alloc(padding))
    }
  }
  chunks.push(Buffer.alloc(1024))
  return gzipSync(Buffer.concat(chunks))
}

async function createRawArchive(root, name, innerEntries, extraOuterEntries = []) {
  const innerArchive = createTarGzip(innerEntries)
  const archive = path.join(root, name)
  await writeFile(
    archive,
    createTarGzip([
      { name: 'random_token_studio.sql.gz', content: gzipSync('SELECT 1;\n') },
      { name: 'server-data.tgz', content: innerArchive },
      { name: 'manifest.txt', content: 'created_at=test\n' },
      ...extraOuterEntries,
    ]),
  )
  await writeArchiveChecksum(archive)
  return archive
}

async function createFakeDocker(root) {
  const binaryDirectory = path.join(root, 'bin')
  const dockerPath = path.join(binaryDirectory, 'docker')
  await mkdir(binaryDirectory, { recursive: true })
  await writeFile(
    dockerPath,
    [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      'command_name="${1:-}"',
      'if [[ "$#" -gt 0 ]]; then shift; fi',
      '{',
      '  printf "%s" "${command_name}"',
      '  for argument in "$@"; do printf "\\t%s" "${argument}"; done',
      '  printf "\\n"',
      '} >> "${FAKE_DOCKER_LOG}"',
      'case "${command_name}" in',
      '  run)',
      '    if [[ "${FAKE_DOCKER_MEDIA_DELETE:-0}" == "1" ]]; then',
      '      mount_root=""',
      '      node_program=""',
      '      while [[ "$#" -gt 0 ]]; do',
      '        case "$1" in',
      '          --mount)',
      '            shift',
      '            mount_root="${1#type=bind,src=}"',
      '            mount_root="${mount_root%,dst=/data}"',
      '            ;;',
      '          -e)',
      '            shift',
      '            node_program="$1"',
      '            ;;',
      '        esac',
      '        if [[ "$#" -gt 0 ]]; then shift; fi',
      '      done',
      '      test -n "${mount_root}"',
      '      test -n "${node_program}"',
      '      mount_identity="$(stat -c "%d:%i" "${mount_root}" 2>/dev/null || stat -f "%d:%i" "${mount_root}")"',
      '      node --input-type=module -e "${node_program}" "${mount_root}" "${mount_identity}"',
      '    else',
      '      printf "fake-container-id\\n"',
      '    fi',
      '    ;;',
      '  exec)',
      '    if [[ " $* " == *" mysqladmin ping "* ]]; then exit 0; fi',
      '    if [[ "${1:-}" == "-i" ]]; then',
      '      cat >> "${FAKE_DOCKER_STDIN_LOG}"',
      '      if [[ "${FAKE_DOCKER_IMPORT_FAIL:-0}" == "1" ]]; then exit 42; fi',
      '    fi',
      '    if [[ "$*" == *"SELECT (SELECT COUNT"* ]]; then printf "1\\t2\\t3\\t4\\t5\\n"; fi',
      '    ;;',
      '  logs)',
      '    printf "fake mysql logs\\n"',
      '    ;;',
      'esac',
    ].join('\n'),
  )
  await chmod(dockerPath, 0o755)
  return binaryDirectory
}

async function createFakeFullBackupRuntime(root) {
  const binaryDirectory = path.join(root, 'backup-bin')
  const composePath = path.join(binaryDirectory, 'docker-compose')
  const dockerPath = path.join(binaryDirectory, 'docker')
  const tarPath = path.join(binaryDirectory, 'tar')
  const appStatePath = path.join(root, 'app-state.txt')
  const systemTar = (await execFileAsync('sh', ['-lc', 'command -v tar'])).stdout.trim()
  await mkdir(binaryDirectory, { recursive: true })
  await writeFile(appStatePath, 'running\n')
  await writeFile(composePath, [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'printf "compose\\t%s\\n" "$*" >> "${FAKE_BACKUP_OPERATIONS_LOG}"',
    'case "${1:-}" in',
    '  ps)',
    '    if [[ "${*: -1}" == "db" ]]; then printf "fake-db\\n"; else printf "fake-app\\n"; fi',
    '    ;;',
    '  stop)',
    '    printf "stopped\\n" > "${FAKE_BACKUP_APP_STATE}"',
    '    ;;',
    '  up)',
    '    printf "running\\n" > "${FAKE_BACKUP_APP_STATE}"',
    '    ;;',
    'esac',
  ].join('\n'))
  await writeFile(dockerPath, [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'printf "docker\\t%s\\n" "$*" >> "${FAKE_BACKUP_OPERATIONS_LOG}"',
    'case "${1:-}" in',
    '  compose)',
    '    shift',
    '    exec "$(dirname "$0")/docker-compose" "$@"',
    '    ;;',
    '  inspect)',
    '    if [[ "$*" == *"State.Running"* ]]; then',
    '      if grep -q running "${FAKE_BACKUP_APP_STATE}"; then printf "true\\n"; else printf "false\\n"; fi',
    '    elif [[ "$*" == *".Image"* ]]; then printf "fake-app-image\\n"; fi',
    '    ;;',
    '  exec)',
    '    if [[ "$*" == *"mysqldump"* ]]; then',
    '      printf "CREATE TABLE example (id INT);\\n"',
    '    elif [[ " ${*} " == *" -i "* ]]; then',
    '      sql="$(cat)"',
    '      if [[ "${sql}" == *"START TRANSACTION;"* ]]; then printf "purge\\t%s\\n" "$(cat "${FAKE_BACKUP_APP_STATE}")" >> "${FAKE_BACKUP_OPERATIONS_LOG}"; fi',
    '    fi',
    '    ;;',
    'esac',
  ].join('\n'))
  await writeFile(tarPath, [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'output=""',
    'arguments=("$@")',
    'for ((index = 0; index < ${#arguments[@]}; index++)); do',
    '  if [[ "${arguments[index]}" == "-czf" ]]; then output="${arguments[index + 1]}"; break; fi',
    'done',
    'printf "tar\\t%s\\n" "${output}" >> "${FAKE_BACKUP_OPERATIONS_LOG}"',
    'if [[ "${FAKE_TAR_FAIL_OUTER:-0}" == "1" && "${output##*/}" == random_token_studio_full-*.tar.gz ]]; then',
    '  printf "partial archive" > "${output}"',
    '  exit 55',
    'fi',
    `exec ${JSON.stringify(systemTar)} "$@"`,
  ].join('\n'))
  await Promise.all([composePath, dockerPath, tarPath].map((file) => chmod(file, 0o755)))
  return { appStatePath, binaryDirectory }
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('cloud backup shell scripts', () => {
  it('checks the requested archive instead of the path stored in a checksum file', async () => {
    const root = await temporaryRoot()
    const archive = await createValidArchive(root)
    await writeFile(`${archive}.sha256`, `${sha256(await readFile(archive))}  /obsolete/location/backup.tar.gz\n`)

    const result = await execFileAsync('bash', [verifyScript, archive], {
      env: { ...process.env, BACKUP_DIR: root },
    })

    assert.match(result.stdout, /SHA256 通过/)
    assert.match(result.stdout, /备份校验通过/)
  })

  it('rejects changed archives and missing checksums by default', async () => {
    const root = await temporaryRoot()
    const archive = await createValidArchive(root)
    await writeFile(`${archive}.sha256`, `${sha256(await readFile(archive))}  backup.tar.gz\n`)
    await appendFile(archive, 'tampered')

    await assert.rejects(
      execFileAsync('bash', [verifyScript, archive], { env: { ...process.env, BACKUP_DIR: root } }),
      (error) => {
        assert.match(`${error.stderr ?? ''}`, /SHA256 不匹配/)
        return true
      },
    )

    const legacyArchive = path.join(root, 'legacy.tar.gz')
    await cp(await createValidArchive(root, 'verified.tar.gz'), legacyArchive)
    await assert.rejects(
      execFileAsync('bash', [verifyScript, legacyArchive], { env: { ...process.env, BACKUP_DIR: root } }),
      (error) => {
        assert.match(`${error.stderr ?? ''}`, /缺少 SHA256 校验文件/)
        return true
      },
    )
    const legacyResult = await execFileAsync('bash', [verifyScript, legacyArchive], {
      env: { ...process.env, ALLOW_UNVERIFIED_BACKUP: '1', BACKUP_DIR: root },
    })
    assert.match(legacyResult.stdout, /备份校验通过/)
  })

  it('rejects traversal paths and links before extracting backup archives', async () => {
    const root = await temporaryRoot()
    const validInnerEntries = [
      { name: 'server-data/', type: '5' },
      { name: 'server-data/value.txt', content: 'data\n' },
    ]
    const traversalArchive = await createRawArchive(
      root,
      'traversal.tar.gz',
      validInnerEntries,
      [{ name: '../escape.txt', content: 'escape\n' }],
    )

    await assert.rejects(
      execFileAsync('bash', [verifyScript, traversalArchive], {
        env: { ...process.env, BACKUP_DIR: root },
      }),
      (error) => {
        assert.match(`${error.stderr ?? ''}`, /不安全路径|member name contains '\.\.'/i)
        return true
      },
    )

    const absoluteArchive = await createRawArchive(
      root,
      'absolute.tar.gz',
      validInnerEntries,
      [{ name: '/absolute-escape.txt', content: 'escape\n' }],
    )
    await assert.rejects(
      execFileAsync('bash', [verifyScript, absoluteArchive], {
        env: { ...process.env, BACKUP_DIR: root },
      }),
      (error) => {
        assert.match(`${error.stderr ?? ''}`, /不安全路径|removing leading/i)
        return true
      },
    )

    const symlinkArchive = await createRawArchive(root, 'symlink.tar.gz', [
      { name: 'server-data/', type: '5' },
      { name: 'server-data/escape', type: '2', linkName: '../../outside' },
    ])
    await assert.rejects(
      execFileAsync('bash', [verifyScript, symlinkArchive], {
        env: { ...process.env, BACKUP_DIR: root },
      }),
      (error) => {
        assert.match(`${error.stderr ?? ''}`, /不允许的链接或特殊文件类型/)
        return true
      },
    )
  })

  it('enforces configurable archive entry, single-item and expanded-byte budgets', async () => {
    const root = await temporaryRoot()
    const manyEntriesArchive = await createRawArchive(root, 'many-entries.tar.gz', [
      { name: 'server-data/', type: '5' },
      { name: 'server-data/a.txt', content: 'a' },
      { name: 'server-data/b.txt', content: 'b' },
      { name: 'server-data/c.txt', content: 'c' },
    ])
    await assert.rejects(
      execFileAsync('bash', [verifyScript, manyEntriesArchive], {
        env: { ...process.env, BACKUP_ARCHIVE_MAX_ENTRIES: '3', BACKUP_DIR: root },
      }),
      (error) => {
        assert.match(`${error.stderr ?? ''}`, /归档文件数超过预算/)
        return true
      },
    )

    const largeEntryArchive = await createRawArchive(root, 'large-entry.tar.gz', [
      { name: 'server-data/', type: '5' },
      { name: 'server-data/large.txt', content: 'x'.repeat(2048) },
    ])
    await assert.rejects(
      execFileAsync('bash', [verifyScript, largeEntryArchive], {
        env: { ...process.env, BACKUP_ARCHIVE_MAX_ENTRY_BYTES: '1024', BACKUP_DIR: root },
      }),
      (error) => {
        assert.match(`${error.stderr ?? ''}`, /归档单项字节数超过预算/)
        return true
      },
    )

    const expandedArchive = await createRawArchive(root, 'expanded.tar.gz', [
      { name: 'server-data/', type: '5' },
      { name: 'server-data/a.txt', content: 'a'.repeat(700) },
      { name: 'server-data/b.txt', content: 'b'.repeat(700) },
    ])
    await assert.rejects(
      execFileAsync('bash', [verifyScript, expandedArchive], {
        env: { ...process.env, BACKUP_ARCHIVE_MAX_EXPANDED_BYTES: '1024', BACKUP_DIR: root },
      }),
      (error) => {
        assert.match(`${error.stderr ?? ''}`, /归档展开总字节数超过预算/)
        return true
      },
    )
  })

  it('rejects a restore drill database that matches production before Docker access', async () => {
    const root = await temporaryRoot()
    const appDirectory = path.join(root, 'app')
    await mkdir(appDirectory, { recursive: true })
    await writeFile(path.join(appDirectory, '.env'), 'DB_NAME=production_data\n')

    await assert.rejects(
      execFileAsync('bash', [restoreDrillScript], {
        env: {
          ...process.env,
          APP_DIR: appDirectory,
          BACKUP_DIR: root,
          RESTORE_DRILL_DB: 'production_data',
        },
      }),
      (error) => {
        assert.match(`${error.stderr ?? ''}`, /与生产库或 MySQL 系统库冲突/)
        return true
      },
    )
  })

  it('imports restore drills only into an isolated MySQL container', async () => {
    const root = await temporaryRoot()
    const appDirectory = path.join(root, 'app')
    const dockerLog = path.join(root, 'docker.log')
    const dockerStdinLog = path.join(root, 'docker-stdin.log')
    const restoreLog = path.join(root, 'restore.log')
    const maliciousSql = [
      'USE `production_data`;',
      'DROP DATABASE `production_data`;',
      'CREATE TABLE `production_data`.dangerous (id INT);',
      '',
    ].join('\n')
    await mkdir(appDirectory, { recursive: true })
    await writeFile(path.join(appDirectory, '.env'), 'DB_NAME=production_data\n')
    const archive = await createValidArchive(root, 'isolated.tar.gz', maliciousSql)
    await writeArchiveChecksum(archive)
    const binaryDirectory = await createFakeDocker(root)

    const result = await execFileAsync('bash', [restoreDrillScript, archive], {
      env: {
        ...process.env,
        APP_DIR: appDirectory,
        BACKUP_DIR: root,
        FAKE_DOCKER_LOG: dockerLog,
        FAKE_DOCKER_STDIN_LOG: dockerStdinLog,
        PATH: `${binaryDirectory}:${process.env.PATH}`,
        RESTORE_DRILL_DB: 'restore_drill',
        RESTORE_DRILL_LOG: restoreLog,
        RESTORE_DRILL_MYSQL_IMAGE: 'mysql:8.0-test',
        RESTORE_DRILL_STARTUP_RETRIES: '1',
      },
    })

    assert.match(result.stdout, /恢复演练通过/)
    assert.equal(await readFile(dockerStdinLog, 'utf8'), maliciousSql)
    const dockerCalls = (await readFile(dockerLog, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => line.split('\t'))
    const runCall = dockerCalls.find(([command]) => command === 'run')
    assert.ok(runCall)
    const runArguments = runCall.slice(1)
    assert.equal(runArguments[runArguments.indexOf('--network') + 1], 'none')
    assert.equal(runArguments[runArguments.indexOf('--') + 1], 'mysql:8.0-test')
    assert.equal(
      runArguments.some((argument) =>
        argument === '-v'
        || argument.startsWith('--volume')
        || argument.startsWith('--mount')
        || argument === '-p'
        || argument.startsWith('--publish')),
      false,
    )
    assert.equal(runArguments.some((argument) => argument.includes(appDirectory)), false)

    const containerName = runArguments[runArguments.indexOf('--name') + 1]
    const execCalls = dockerCalls.filter(([command]) => command === 'exec')
    assert.ok(execCalls.length >= 3)
    for (const [, ...execArguments] of execCalls) {
      assert.equal(execArguments[execArguments[0] === '-i' ? 1 : 0], containerName)
    }
    assert.ok(
      dockerCalls.some(
        ([command, forceFlag, target]) =>
          command === 'rm' && forceFlag === '-f' && target === containerName,
      ),
    )
    assert.match(await readFile(restoreLog, 'utf8'), /isolation=container/)
  })

  it('removes the isolated restore container when SQL import fails', async () => {
    const root = await temporaryRoot()
    const appDirectory = path.join(root, 'app')
    const dockerLog = path.join(root, 'docker.log')
    const archive = await createValidArchive(root, 'failed-import.tar.gz', 'SELECT 1;\n')
    await mkdir(appDirectory, { recursive: true })
    await writeFile(path.join(appDirectory, '.env'), 'DB_NAME=production_data\n')
    await writeArchiveChecksum(archive)
    const binaryDirectory = await createFakeDocker(root)

    await assert.rejects(
      execFileAsync('bash', [restoreDrillScript, archive], {
        env: {
          ...process.env,
          APP_DIR: appDirectory,
          BACKUP_DIR: root,
          FAKE_DOCKER_IMPORT_FAIL: '1',
          FAKE_DOCKER_LOG: dockerLog,
          FAKE_DOCKER_STDIN_LOG: path.join(root, 'docker-stdin.log'),
          PATH: `${binaryDirectory}:${process.env.PATH}`,
          RESTORE_DRILL_DB: 'restore_drill',
          RESTORE_DRILL_LOG: path.join(root, 'restore.log'),
          RESTORE_DRILL_MYSQL_IMAGE: 'mysql:8.0-test',
          RESTORE_DRILL_STARTUP_RETRIES: '1',
        },
      }),
    )

    const dockerCalls = (await readFile(dockerLog, 'utf8')).trim().split('\n')
    const runCall = dockerCalls.find((line) => line.startsWith('run\t'))
    assert.ok(runCall)
    const runArguments = runCall.split('\t')
    const containerName = runArguments[runArguments.indexOf('--name') + 1]
    assert.ok(dockerCalls.includes(`rm\t-f\t${containerName}`))
  })

  it('deletes only regular media files below real non-symlink parents', async () => {
    const root = await temporaryRoot()
    const serverData = path.join(root, 'server-data')
    const materials = path.join(serverData, 'uploads', 'materials')
    const outside = path.join(root, 'outside')
    const safeFile = path.join(materials, 'safe.txt')
    const outsideFile = path.join(outside, 'outside.txt')
    const candidates = path.join(root, 'candidates.txt')
    const dockerLog = path.join(root, 'media-docker.log')
    await mkdir(materials, { recursive: true })
    await mkdir(outside, { recursive: true })
    await writeFile(safeFile, 'safe\n')
    await writeFile(outsideFile, 'outside\n')
    await symlink(outside, path.join(materials, 'linked-directory'))
    await symlink(outsideFile, path.join(materials, 'linked-file'))
    await writeFile(
      candidates,
      [
        'uploads/materials/safe.txt',
        'uploads/materials/linked-directory/outside.txt',
        'uploads/materials/linked-file',
        'uploads/materials/../outside.txt',
        'uploads/materials-other/outside.txt',
        '',
      ].join('\n'),
    )

    const binaryDirectory = await createFakeDocker(root)
    const mediaCleanupEnv = {
      ...process.env,
      FAKE_DOCKER_LOG: dockerLog,
      FAKE_DOCKER_MEDIA_DELETE: '1',
      PATH: `${binaryDirectory}:${process.env.PATH}`,
    }
    const result = await execFileAsync(
      'bash',
      [safeDeleteMediaScript, serverData, candidates, 'fake-app-image'],
      { env: mediaCleanupEnv },
    )
    assert.equal(result.stdout.trim(), '1')
    await assert.rejects(access(safeFile))
    await access(outsideFile)
    assert.match(result.stderr, /符号链接|不安全媒体路径|非素材媒体路径/)

    const linkedRoot = path.join(root, 'linked-root')
    const linkedUploads = path.join(linkedRoot, 'uploads')
    const linkedCandidates = path.join(root, 'linked-candidates.txt')
    await mkdir(linkedUploads, { recursive: true })
    await symlink(outside, path.join(linkedUploads, 'materials'))
    await writeFile(linkedCandidates, 'uploads/materials/outside.txt\n')
    const linkedResult = await execFileAsync(
      'bash',
      [safeDeleteMediaScript, linkedRoot, linkedCandidates, 'fake-app-image'],
      { env: mediaCleanupEnv },
    )
    assert.equal(linkedResult.stdout.trim(), '0')
    await access(outsideFile)
    assert.match(linkedResult.stderr, /目录边界包含符号链接/)

    const runCall = (await readFile(dockerLog, 'utf8')).trim().split('\t')
    assert.equal(runCall[0], 'run')
    const runArguments = runCall.slice(1)
    assert.equal(runArguments[runArguments.indexOf('--network') + 1], 'none')
    assert.ok(runArguments.includes('--read-only'))
    assert.equal(runArguments[runArguments.indexOf('--cap-drop') + 1], 'ALL')
    assert.equal(runArguments[runArguments.indexOf('--user') + 1], `${process.getuid()}:${process.getgid()}`)
    assert.equal(runArguments.filter((argument) => argument === '--mount').length, 1)
    assert.equal(
      runArguments[runArguments.indexOf('--mount') + 1],
      `type=bind,src=${await realpath(serverData)},dst=/data`,
    )
    assert.equal(runArguments[runArguments.indexOf('--') + 1], 'fake-app-image')

    const fullBackupSource = await readFile(fullBackupScript, 'utf8')
    assert.match(fullBackupSource, /cloud-safe-delete-media\.sh/)
    assert.match(fullBackupSource, /cloud-verify-backup\.sh/)
    assert.doesNotMatch(fullBackupSource, /rm -f "server-data\/\$\{file_path\}"/)
  })

  it('skips scheduled backups only after confirmed remote success', async () => {
    const root = await temporaryRoot()
    const appDirectory = path.join(root, 'app')
    const backupDirectory = path.join(root, 'backups')
    const serverData = path.join(appDirectory, 'server-data')
    await mkdir(serverData, { recursive: true })
    await mkdir(backupDirectory, { recursive: true })
    const today = new Date().toISOString().slice(0, 10).replaceAll('-', '')
    await writeFile(path.join(backupDirectory, `random_token_studio_full-${today}-120000.tar.gz`), 'local-only\n')
    await writeFile(path.join(serverData, 'remote-backup-status.json'), `${JSON.stringify({
      enabled: true,
      ok: false,
      successfulAt: null,
      message: '异地备份上传或校验失败',
    }, null, 2)}\n`)

    await assert.rejects(
      execFileAsync('bash', [scheduledBackupScript], {
        env: {
          ...process.env,
          APP_DIR: appDirectory,
          BACKUP_DIR: backupDirectory,
          BACKUP_INTERVAL_DAYS: '14',
          PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        },
      }),
      (error) => {
        assert.doesNotMatch(`${error.stdout ?? ''}${error.stderr ?? ''}`, /未到备份周期/)
        return true
      },
    )

    await writeFile(path.join(serverData, 'remote-backup-status.json'), `${JSON.stringify({
      enabled: true,
      ok: true,
      successfulAt: new Date().toISOString(),
      message: '异地备份上传并校验成功',
    }, null, 2)}\n`)
    const skipped = await execFileAsync('bash', [scheduledBackupScript], {
      env: {
        ...process.env,
        APP_DIR: appDirectory,
        BACKUP_DIR: backupDirectory,
        BACKUP_INTERVAL_DAYS: '14',
      },
    })
    assert.match(skipped.stdout, /未到备份周期：最近异地成功/)
  })

  it('captures database and media under a real app stop barrier before atomic publication', async () => {
    const root = await temporaryRoot()
    const appDirectory = path.join(root, 'app')
    const backupDirectory = path.join(root, 'backups')
    const operationsLog = path.join(root, 'backup-operations.log')
    await mkdir(path.join(appDirectory, 'server-data'), { recursive: true })
    await writeFile(path.join(appDirectory, 'server-data', 'asset.txt'), 'asset\n')
    const runtime = await createFakeFullBackupRuntime(root)

    const result = await execFileAsync('bash', [fullBackupScript], {
      env: {
        ...process.env,
        APP_DIR: appDirectory,
        BACKUP_DIR: backupDirectory,
        FAKE_BACKUP_APP_STATE: runtime.appStatePath,
        FAKE_BACKUP_OPERATIONS_LOG: operationsLog,
        PATH: `${runtime.binaryDirectory}:${process.env.PATH}`,
        RECYCLE_BIN_RETENTION_DAYS: 'disabled',
      },
    })

    assert.match(result.stdout, /备份停写屏障已建立/)
    assert.match(result.stdout, /完整备份已生成/)
    assert.equal((await readFile(runtime.appStatePath, 'utf8')).trim(), 'running')
    const operations = (await readFile(operationsLog, 'utf8')).trim().split('\n')
    const stopIndex = operations.findIndex((line) => line.startsWith('compose\tstop '))
    const dumpIndex = operations.findIndex((line) => line.includes('mysqldump'))
    const mediaIndex = operations.findIndex((line) => line.endsWith('/server-data.tgz'))
    const resumeIndex = operations.findIndex((line) => line.startsWith('compose\tup -d '))
    assert.ok(stopIndex >= 0 && stopIndex < dumpIndex)
    assert.ok(dumpIndex < mediaIndex && mediaIndex < resumeIndex)

    const published = (await readdir(backupDirectory)).filter((name) => /^random_token_studio_full-.*\.tar\.gz$/.test(name))
    assert.equal(published.length, 1)
    await access(path.join(backupDirectory, `${published[0]}.sha256`))
    assert.equal((await readdir(backupDirectory)).some((name) => name.startsWith('.full-')), false)
  })

  it('does not expose a partial final archive when publication assembly fails', async () => {
    const root = await temporaryRoot()
    const appDirectory = path.join(root, 'app')
    const backupDirectory = path.join(root, 'backups')
    const operationsLog = path.join(root, 'backup-operations.log')
    await mkdir(path.join(appDirectory, 'server-data'), { recursive: true })
    await writeFile(path.join(appDirectory, 'server-data', 'asset.txt'), 'asset\n')
    const runtime = await createFakeFullBackupRuntime(root)

    await assert.rejects(execFileAsync('bash', [fullBackupScript], {
      env: {
        ...process.env,
        APP_DIR: appDirectory,
        BACKUP_DIR: backupDirectory,
        FAKE_BACKUP_APP_STATE: runtime.appStatePath,
        FAKE_BACKUP_OPERATIONS_LOG: operationsLog,
        FAKE_TAR_FAIL_OUTER: '1',
        PATH: `${runtime.binaryDirectory}:${process.env.PATH}`,
        RECYCLE_BIN_RETENTION_DAYS: 'disabled',
      },
    }))

    assert.equal((await readFile(runtime.appStatePath, 'utf8')).trim(), 'running')
    const names = await readdir(backupDirectory)
    assert.equal(names.some((name) => /^random_token_studio_full-.*\.tar\.gz(?:\.sha256)?$/.test(name)), false)
    assert.equal(names.some((name) => name.startsWith('.full-')), false)
  })

  it('permanently purges only in a second verified stop window after backup publication', async () => {
    const root = await temporaryRoot()
    const appDirectory = path.join(root, 'app')
    const backupDirectory = path.join(root, 'backups')
    const operationsLog = path.join(root, 'purge-operations.log')
    await mkdir(path.join(appDirectory, 'server-data'), { recursive: true })
    const runtime = await createFakeFullBackupRuntime(root)
    await execFileAsync('bash', [fullBackupScript], { env: { ...process.env, APP_DIR: appDirectory, BACKUP_DIR: backupDirectory,
      FAKE_BACKUP_APP_STATE: runtime.appStatePath, FAKE_BACKUP_OPERATIONS_LOG: operationsLog,
      PATH: `${runtime.binaryDirectory}:${process.env.PATH}`, RECYCLE_BIN_RETENTION_DAYS: '14' } })
    const operations = (await readFile(operationsLog, 'utf8')).trim().split('\n')
    const stops = operations.map((line, index) => line.startsWith('compose\tstop ') ? index : -1).filter((index) => index >= 0)
    const purges = operations.map((line, index) => line.startsWith('purge\t') ? index : -1).filter((index) => index >= 0)
    assert.equal(stops.length, 2)
    assert.equal(purges.length, 1)
    assert.equal(operations[purges[0]], 'purge\tstopped')
    assert.ok(purges[0] > stops[1])
    assert.ok(operations.slice(purges[0] + 1).some((line) => line.startsWith('compose\tup -d ')))
    assert.equal((await readFile(runtime.appStatePath, 'utf8')).trim(), 'running')
  })

  it('refuses to purge the entire recycle bin when retention is zero without an explicit confirmation', async () => {
    await assert.rejects(execFileAsync('bash', [fullBackupScript], {
      env: { ...process.env, RECYCLE_BIN_RETENTION_DAYS: '0', RECYCLE_BIN_PURGE_ALL: '' },
    }), (error) => /RECYCLE_BIN_PURGE_ALL/.test(`${error.stderr ?? error.message}`))
  })
})
