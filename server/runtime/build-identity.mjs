import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'

const SOURCE_DIRECTORIES = ['src', 'public', 'shared']
// Vite 引用的构建辅助文件也影响产物，不能只比较浏览器源码。
const SOURCE_FILES = ['index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'scripts/serviceWorkerShell.ts']
const NON_BUILD_SOURCE_PATTERN = /(?:^|\/)(?:__tests__|tests?|snapshots)(?:\/|$)|\.(?:test|spec)\.[^/]+$/

async function existingFilePaths(projectRoot) {
  const paths = []
  for (const relativePath of SOURCE_FILES) {
    if (await isFile(path.join(projectRoot, relativePath))) paths.push(relativePath)
  }
  for (const directory of SOURCE_DIRECTORIES) {
    if (await isDirectory(path.join(projectRoot, directory))) {
      await collectFiles(projectRoot, directory, paths)
    }
  }
  return paths.filter((filePath) => !NON_BUILD_SOURCE_PATTERN.test(filePath)).sort()
}

async function collectFiles(projectRoot, relativeDirectory, paths) {
  const entries = await readdir(path.join(projectRoot, relativeDirectory), { withFileTypes: true })
  for (const entry of entries) {
    const relativePath = path.posix.join(relativeDirectory, entry.name)
    if (entry.isDirectory()) await collectFiles(projectRoot, relativePath, paths)
    else if (entry.isFile()) paths.push(relativePath)
  }
}

async function isFile(filePath) {
  return stat(filePath).then((value) => value.isFile()).catch(() => false)
}

async function isDirectory(filePath) {
  return stat(filePath).then((value) => value.isDirectory()).catch(() => false)
}

export async function frontendSourceFingerprint(projectRoot) {
  const paths = await existingFilePaths(projectRoot)
  if (!paths.length) return null
  const hash = createHash('sha256')
  for (const relativePath of paths) {
    hash.update(relativePath)
    hash.update('\0')
    hash.update(await readFile(path.join(projectRoot, relativePath)))
    hash.update('\0')
  }
  return hash.digest('hex')
}

async function frontendSourceMetadataFingerprint(projectRoot) {
  const paths = await existingFilePaths(projectRoot)
  if (!paths.length) return null
  const hash = createHash('sha256')
  for (const relativePath of paths) {
    const metadata = await stat(path.join(projectRoot, relativePath))
    hash.update(relativePath)
    hash.update('\0')
    hash.update(`${metadata.size}:${metadata.mtimeMs}`)
    hash.update('\0')
  }
  return hash.digest('hex')
}

function gitRevision(projectRoot) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: projectRoot, encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

export async function createFrontendBuildIdentity(projectRoot, env = process.env) {
  const revision = `${env.APP_RELEASE_SHA ?? ''}`.trim() || gitRevision(projectRoot) || 'development'
  const [sourceFingerprint, sourceMetadataFingerprint] = await Promise.all([
    frontendSourceFingerprint(projectRoot),
    frontendSourceMetadataFingerprint(projectRoot),
  ])
  const buildId = `${revision.slice(0, 12)}-${(sourceFingerprint ?? revision).slice(0, 12)}`
  return Object.freeze({
    schemaVersion: 2,
    buildId,
    revision,
    sourceFingerprint,
    sourceMetadataFingerprint,
    builtAt: new Date().toISOString(),
  })
}

export async function assertCurrentFrontendBuild({ projectRoot, distDir, env = process.env }) {
  const buildInfoPath = path.join(distDir, 'build-info.json')
  let buildInfo
  try {
    buildInfo = JSON.parse(await readFile(buildInfoPath, 'utf8'))
  } catch {
    throw new Error('缺少前端构建身份，请先运行 npm run build')
  }
  if (!buildInfo?.buildId || !buildInfo?.revision) throw new Error('前端构建身份无效，请重新运行 npm run build')

  const expectedRevision = `${env.APP_RELEASE_SHA ?? ''}`.trim()
  if (expectedRevision && expectedRevision !== 'development' && buildInfo.revision !== expectedRevision) {
    throw new Error(`前端构建版本不匹配：期望 ${expectedRevision}，实际 ${buildInfo.revision}`)
  }

  // 只有源码工作区才校验内容指纹；生产镜像不携带 src，使用 release SHA 校验。
  if (await isDirectory(path.join(projectRoot, 'src')) && await isFile(path.join(projectRoot, 'vite.config.ts'))) {
    const metadataFingerprint = await frontendSourceMetadataFingerprint(projectRoot)
    const metadataMatches = Boolean(
      buildInfo.sourceMetadataFingerprint && metadataFingerprint === buildInfo.sourceMetadataFingerprint,
    )
    const contentMatches = metadataMatches || (
      buildInfo.sourceFingerprint && await frontendSourceFingerprint(projectRoot) === buildInfo.sourceFingerprint
    )
    if (!contentMatches) {
      throw new Error('前端源码已更新，dist 仍是旧版；请运行 npm run build 后再启动服务')
    }
  }
  return buildInfo
}
