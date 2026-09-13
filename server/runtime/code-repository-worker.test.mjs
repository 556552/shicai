import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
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
