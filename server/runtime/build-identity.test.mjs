import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { assertCurrentFrontendBuild, createFrontendBuildIdentity } from './build-identity.mjs'

test('构建身份阻止源码已变更的旧 dist 启动', async () => {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'random-token-build-'))
  const distDir = path.join(projectRoot, 'dist')
  try {
    await mkdir(path.join(projectRoot, 'src'), { recursive: true })
    await mkdir(distDir, { recursive: true })
    await writeFile(path.join(projectRoot, 'vite.config.ts'), 'export default {}')
    await writeFile(path.join(projectRoot, 'src', 'main.ts'), 'export const value = 1')
    const identity = await createFrontendBuildIdentity(projectRoot, { APP_RELEASE_SHA: 'release-a' })
    await writeFile(path.join(distDir, 'build-info.json'), JSON.stringify(identity))
    await assertCurrentFrontendBuild({ projectRoot, distDir, env: { APP_RELEASE_SHA: 'release-a' } })

    await writeFile(path.join(projectRoot, 'src', 'main.ts'), 'export const value = 2')
    await assert.rejects(
      assertCurrentFrontendBuild({ projectRoot, distDir, env: { APP_RELEASE_SHA: 'release-a' } }),
      /dist 仍是旧版/,
    )
  } finally {
    await rm(projectRoot, { force: true, recursive: true })
  }
})

test('生产运行时拒绝 release SHA 不匹配的构建', async () => {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'random-token-release-'))
  const distDir = path.join(projectRoot, 'dist')
  try {
    await mkdir(distDir, { recursive: true })
    await writeFile(path.join(distDir, 'build-info.json'), JSON.stringify({
      schemaVersion: 1,
      buildId: 'release-a-source-a',
      revision: 'release-a',
      sourceFingerprint: null,
      builtAt: new Date().toISOString(),
    }))
    await assert.rejects(
      assertCurrentFrontendBuild({ projectRoot, distDir, env: { APP_RELEASE_SHA: 'release-b' } }),
      /版本不匹配/,
    )
  } finally {
    await rm(projectRoot, { force: true, recursive: true })
  }
})

test('构建身份包含 Service Worker 清单生成器的变化', async () => {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'random-token-shell-build-'))
  const distDir = path.join(projectRoot, 'dist')
  try {
    await mkdir(path.join(projectRoot, 'scripts'), { recursive: true })
    await mkdir(path.join(projectRoot, 'src'), { recursive: true })
    await mkdir(distDir, { recursive: true })
    await writeFile(path.join(projectRoot, 'vite.config.ts'), 'export default {}')
    const helperPath = path.join(projectRoot, 'scripts', 'serviceWorkerShell.ts')
    await writeFile(helperPath, 'export const files = []')
    const env = { APP_RELEASE_SHA: 'release-a' }
    const identity = await createFrontendBuildIdentity(projectRoot, env)
    await writeFile(path.join(distDir, 'build-info.json'), JSON.stringify(identity))
    await assertCurrentFrontendBuild({ projectRoot, distDir, env })
    await writeFile(helperPath, 'export const files = ["entry.js"]')
    const changed = await createFrontendBuildIdentity(projectRoot, env)
    assert.notEqual(changed.sourceFingerprint, identity.sourceFingerprint)
    await assert.rejects(assertCurrentFrontendBuild({ projectRoot, distDir, env }), /dist 仍是旧版/)
  } finally {
    await rm(projectRoot, { force: true, recursive: true })
  }
})
