import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { snapshotCodeRepository } from './code-repository-worker.mjs'

const execFileAsync = promisify(execFile)
const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'shicai-code-repository-'))
after(() => import('node:fs/promises').then(({ rm }) => rm(temporaryRoot, { recursive: true, force: true })))

test('failed repository archives remove staging directories without touching completed snapshots', async () => {
  const repositoryPath = path.join(temporaryRoot, 'oversized-repository')
  const snapshotRoot = path.join(temporaryRoot, 'failed-snapshots')
  const workerTemporaryRoot = path.join(temporaryRoot, 'failed-worker')
  await execFileAsync('git', ['init', repositoryPath])
  await writeFile(path.join(repositoryPath, 'large.bin'), randomBytes(2 * 1024 * 1024))
  await execFileAsync('git', ['-C', repositoryPath, 'add', '.'])
  await execFileAsync('git', ['-C', repositoryPath, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'large fixture'])
  const input = {
    source: repositoryPath, snapshotRoot, temporaryRoot: workerTemporaryRoot,
    allowedLocalRoots: [temporaryRoot],
  }
  const completed = await snapshotCodeRepository(input)
  await assert.rejects(snapshotCodeRepository({ ...input, limits: { maxArchiveBytes: 1024 * 1024 } }), /快照超过/)
  assert.deepEqual((await readdir(path.join(snapshotRoot, completed.snapshot.sourceKey))).sort(), [completed.snapshot.id, 'latest.json'].sort())
  assert.equal((await snapshotCodeRepository(input)).cached, true)
  assert.deepEqual(await readdir(workerTemporaryRoot), [])
})

test('code repository worker creates immutable Git archives, cached snapshots and commit diffs', async () => {
  const repositoryPath = path.join(temporaryRoot, 'repository')
  const snapshotRoot = path.join(temporaryRoot, 'snapshots')
  const workerTemporaryRoot = path.join(temporaryRoot, 'worker')
  await execFileAsync('git', ['init', repositoryPath])
  await execFileAsync('git', ['-C', repositoryPath, 'config', 'user.name', 'Snapshot Test'])
  await execFileAsync('git', ['-C', repositoryPath, 'config', 'user.email', 'snapshot@example.invalid'])
  await writeFile(path.join(repositoryPath, 'main.ts'), 'export function first() {\n  return 1\n}\n')
  await execFileAsync('git', ['-C', repositoryPath, 'add', 'main.ts'])
  await execFileAsync('git', ['-C', repositoryPath, 'commit', '-m', 'first'])
  const input = {
    source: repositoryPath,
    ref: 'HEAD',
    options: { splitMode: 'symbol' },
    limits: { maxFiles: 100, maxChunks: 100 },
    snapshotRoot,
    temporaryRoot: workerTemporaryRoot,
    allowedLocalRoots: [temporaryRoot],
    allowedRemoteHosts: [],
  }

  const first = await snapshotCodeRepository(input)
  const cached = await snapshotCodeRepository(input)
  assert.equal(first.snapshot.fileCount, 1)
  assert.equal(first.chunks.some((chunk) => chunk.symbolName === 'first'), true)
  assert.equal(cached.cached, true)
  const archive = path.join(snapshotRoot, first.snapshot.sourceKey, first.snapshot.id, 'repository.tar.gz')
  assert.ok((await readFile(archive)).length > 0)

  await writeFile(path.join(repositoryPath, 'main.ts'), 'export function first() {\n  return 2\n}\n\nexport class Added {}\n')
  await execFileAsync('git', ['-C', repositoryPath, 'add', 'main.ts'])
  await execFileAsync('git', ['-C', repositoryPath, 'commit', '-m', 'second'])
  const second = await snapshotCodeRepository(input)

  assert.equal(second.difference.changed, true)
  assert.equal(second.difference.summary.changedFiles, 1)
  assert.equal(second.difference.summary.changedSymbols, 1)
  assert.equal(second.difference.summary.addedSymbols, 1)
  assert.notEqual(second.snapshot.id, first.snapshot.id)
})

test('parser upgrades rebuild legacy cached chunks while preserving their immutable archive', async () => {
  const repositoryPath = path.join(temporaryRoot, 'parser-upgrade')
  await execFileAsync('git', ['init', repositoryPath])
  await writeFile(path.join(repositoryPath, 'main.py'), 'def load():\n    return 1\n\ndef load():\n    return 2\n')
  await execFileAsync('git', ['-C', repositoryPath, 'add', '.'])
  await execFileAsync('git', ['-C', repositoryPath, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'repeated declarations'])
  const input = { source: repositoryPath, snapshotRoot: path.join(temporaryRoot, 'upgrade-snapshots'),
    temporaryRoot: path.join(temporaryRoot, 'upgrade-worker'), allowedLocalRoots: [temporaryRoot] }
  const first = await snapshotCodeRepository(input)
  const sourceDirectory = path.join(input.snapshotRoot, first.snapshot.sourceKey)
  const firstDirectory = path.join(sourceDirectory, first.snapshot.id)
  const manifest = JSON.parse(await readFile(path.join(firstDirectory, 'manifest.json'), 'utf8'))
  const archive = await readFile(path.join(firstDirectory, 'repository.tar.gz'))
  const legacyFingerprint = createHash('sha256').update(JSON.stringify({ options: manifest.options, limits: manifest.limits })).digest('hex')
  const legacyId = `${first.snapshot.commitSha.slice(0, 16)}-${legacyFingerprint.slice(0, 10)}`
  const legacyDirectory = path.join(sourceDirectory, legacyId)
  const legacy = { ...first, snapshot: { ...first.snapshot, id: legacyId }, chunks: [first.chunks[0], first.chunks[0]] }
  const legacyText = JSON.stringify(legacy)
  delete manifest.parserVersion
  await mkdir(legacyDirectory, { recursive: true })
  await writeFile(path.join(legacyDirectory, 'result.json'), legacyText)
  await writeFile(path.join(legacyDirectory, 'manifest.json'), JSON.stringify({ ...manifest, snapshotId: legacyId }))
  await writeFile(path.join(legacyDirectory, 'repository.tar.gz'), archive)
  await writeFile(path.join(sourceDirectory, 'latest.json'), JSON.stringify({ snapshotId: legacyId }))
  if (firstDirectory !== legacyDirectory) await rm(firstDirectory, { recursive: true })

  const rebuilt = await snapshotCodeRepository(input)
  assert.equal(rebuilt.cached, false)
  assert.notEqual(rebuilt.snapshot.id, legacyId)
  assert.equal(new Set(rebuilt.chunks.map((chunk) => chunk.id)).size, 2)
  assert.equal((await snapshotCodeRepository(input)).cached, true)
  assert.equal(await readFile(path.join(legacyDirectory, 'result.json'), 'utf8'), legacyText)
  assert.deepEqual(await readFile(path.join(legacyDirectory, 'repository.tar.gz')), archive)
})
