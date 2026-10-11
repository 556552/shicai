import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { copyFile, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadClipboardHelperRelease } from '../server/runtime/clipboard-helper-release.mjs'

const runFile = promisify(execFile)
const packageVerifier = fileURLToPath(new URL('./verify-clipboard-helper-package.py', import.meta.url))

async function validateBundleConfiguration(archivePath, release) {
  let configuration
  try {
    const args = [packageVerifier, archivePath, ...(release.distribution === 'notarized' ? ['--notarized'] : [])]
    const { stdout } = await runFile('python3', args, { timeout: 240000, maxBuffer: 256 * 1024 })
    configuration = JSON.parse(stdout)
  } catch { throw new Error('助手安装包内置配置、程序或签名校验失败，请重新构建发布') }
  if (configuration.version !== release.version || configuration.minimumMacOS !== release.minimumMacOS) throw new Error('助手安装包内置版本或最低系统版本与发布信息不一致')
  if (JSON.stringify([...configuration.architectures].sort()) !== JSON.stringify([...release.architectures].sort())) throw new Error('助手安装包实际程序架构与发布信息不一致')
  // Reuse the server release validator's URL normalization instead of another address policy.
  const matched = await loadClipboardHelperRelease(path.dirname(archivePath), { serverURL: configuration.serverURL })
  if (!matched.available || JSON.stringify(matched.release) !== JSON.stringify(release)) throw new Error('助手安装包内置服务地址与发布信息不一致')
}

async function assertEmptyDestination(destination) {
  const stat = await lstat(destination).catch((error) => { if (error.code === 'ENOENT') return null; throw error })
  if (stat && (!stat.isDirectory() || (await readdir(destination)).length)) throw new Error('助手暂存目录已有内容或不是目录，请使用新的空目录，避免覆盖有效发布')
}

/** A fresh verified snapshot is committed as one directory; failed staging never leaves a partial release. */
export async function stageClipboardHelperRelease(sourceDirectory, destinationDirectory, { serverURL, serverURLs = [], allowDevelopment = false } = {}) {
  const source = await realpath(path.resolve(sourceDirectory)), destination = path.resolve(destinationDirectory)
  await assertEmptyDestination(destination)
  await mkdir(path.dirname(destination), { recursive: true })
  const parent = await realpath(path.dirname(destination))
  const target = path.join(parent, path.basename(destination))
  if (source === target) throw new Error('助手发布源目录和暂存目录必须不同')
  const result = await loadClipboardHelperRelease(source, { serverURL })
  if (!result.available) throw new Error(result.reason || '助手安装包未发布或校验失败')
  const { release } = result
  if (!release.architectures.includes('arm64') || !release.architectures.includes('x86_64')) throw new Error('网页发布需要 Intel 与 Apple Silicon 通用助手包')
  if (release.distribution !== 'notarized' && !allowDevelopment) throw new Error('公开助手发布需要已公证包；开发验收可显式设置 CLIPBOARD_HELPER_ALLOW_DEVELOPMENT=1')
  const temporary = await mkdtemp(path.join(parent, '.shicai-helper-stage-'))
  try {
    await copyFile(path.join(source, release.fileName), path.join(temporary, release.fileName))
    // Only whitelisted public fields enter the image, never arbitrary metadata or pairing secrets.
    const manifest = JSON.stringify(release)
    await writeFile(path.join(temporary, 'release-metadata.json'), manifest)
    for (const expected of [serverURL, ...serverURLs.filter(Boolean)]) {
      const staged = await loadClipboardHelperRelease(temporary, { serverURL: expected })
      if (!staged.available || JSON.stringify(staged.release) !== manifest) throw new Error(staged.reason || '助手暂存安装包校验失败，发布已停止')
    }
    await validateBundleConfiguration(path.join(temporary, release.fileName), release)
    const fingerprint = createHash('sha256').update(manifest).update(release.sha256).digest('hex')
    // Recheck immediately before rename: a concurrent nonempty destination must never be replaced.
    await assertEmptyDestination(target)
    await rename(temporary, target)
    return fingerprint
  } finally { await rm(temporary, { recursive: true, force: true }) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (!process.argv[2] || !process.argv[3]) throw new Error('Usage: node scripts/stage-clipboard-helper-release.mjs SOURCE DESTINATION [EXPECTED_SERVER_URL...]')
  const fingerprint = await stageClipboardHelperRelease(process.argv[2], process.argv[3], {
    serverURL: process.argv[4], serverURLs: process.argv.slice(5), allowDevelopment: process.env.CLIPBOARD_HELPER_ALLOW_DEVELOPMENT === '1',
  })
  process.stdout.write(fingerprint)
}