import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { snapshotCodeRepository } from './code-repository-worker.mjs'

const execFileAsync = promisify(execFile)
const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'shicai-code-repository-'))
after(() => import('node:fs/promises').then(({ rm }) => rm(temporaryRoot, { recursive: true, force: true })))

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
