import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { access, chmod, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputPath = path.resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('请提供通用 Node runtime 输出路径')
const configuration = JSON.parse(await readFile(
  path.join(projectRoot, 'apple-client', 'Configuration', 'node-runtime.json'),
  'utf8',
))
const cacheRoot = path.resolve(
  process.env.APPLE_NODE_RUNTIME_CACHE ?? path.join(projectRoot, 'build', 'apple-node-runtime-cache'),
)
const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'shicai-node-runtime-'))

try {
  await mkdir(cacheRoot, { recursive: true })
  await mkdir(path.dirname(outputPath), { recursive: true })
  const binaries = []
  for (const architecture of ['arm64', 'x64']) {
    const artifact = configuration.artifacts[architecture]
    if (!artifact?.file || !artifact?.sha256) throw new Error(`Node runtime 配置缺少 ${architecture}`)
    const archive = path.join(cacheRoot, artifact.file)
    if (!await matchesChecksum(archive, artifact.sha256)) {
      await download(`https://nodejs.org/dist/v${configuration.version}/${artifact.file}`, archive)
    }
    if (!await matchesChecksum(archive, artifact.sha256)) throw new Error(`Node runtime 校验和不匹配：${artifact.file}`)
    const extractRoot = path.join(temporaryRoot, architecture)
    await mkdir(extractRoot, { recursive: true })
    execFileSync('tar', ['-xJf', archive, '-C', extractRoot], { stdio: 'inherit' })
    const binary = path.join(extractRoot, artifact.file.replace(/\.tar\.xz$/, ''), 'bin', 'node')
    await access(binary)
    binaries.push(binary)
  }
  execFileSync('lipo', ['-create', ...binaries, '-output', outputPath], { stdio: 'inherit' })
  await chmod(outputPath, 0o755)
  execFileSync('lipo', [outputPath, '-verify_arch', 'arm64', 'x86_64'], { stdio: 'inherit' })
  console.log(`Apple 通用 Node runtime 已生成：${outputPath}`)
} finally {
  await rm(temporaryRoot, { recursive: true, force: true })
}

async function download(url, destination) {
  const response = await fetch(url, { redirect: 'follow' })
  if (!response.ok || !response.body) throw new Error(`下载 Node runtime 失败：HTTP ${response.status}`)
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination, { mode: 0o600 }))
}

async function matchesChecksum(file, expected) {
  try {
    const content = await readFile(file)
    return createHash('sha256').update(content).digest('hex') === expected
  } catch {
    return false
  }
}
