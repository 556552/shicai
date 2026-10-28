import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { directorySize } from './import-staging.mjs'

test('storage scan counts files recursively and treats a missing directory as empty', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'import-storage-scan-'))
  try {
    await mkdir(path.join(root, 'nested'))
    await writeFile(path.join(root, 'nested', 'image'), '12345')
    await writeFile(path.join(root, 'other'), '123')
    assert.equal(await directorySize(root), 8)
    assert.equal(await directorySize(path.join(root, 'missing')), 0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('storage scan fails instead of undercounting an inaccessible path', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'import-storage-scan-'))
  try {
    // 用自引用链接稳定触发 ELOOP，不依赖运行用户是否有管理员权限。
    const loop = path.join(root, 'loop')
    await symlink('loop', loop)
    await assert.rejects(directorySize(loop), { code: 'ELOOP' })
  } finally { await rm(root, { recursive: true, force: true }) }
})