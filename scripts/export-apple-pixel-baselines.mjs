import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourcePath = process.argv.slice(2).find((argument) => !argument.startsWith('--'))
const approve = process.argv.includes('--approve')
if (!sourcePath) throw new Error('请提供包含 .xcresult 的测试结果目录')

const resultBundles = await collectResultBundles(path.resolve(sourcePath))
if (!resultBundles.length) throw new Error('没有找到 .xcresult 测试结果包')
const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'shicai-apple-baselines-'))
const candidates = new Map()

try {
  for (const [index, resultBundle] of resultBundles.entries()) {
    const outputDirectory = path.join(temporaryRoot, `${index + 1}`)
    execFileSync('xcrun', [
      'xcresulttool', 'export', 'attachments',
      '--path', resultBundle,
      '--output-path', outputDirectory,
    ], { stdio: 'inherit' })
    const files = await collectFiles(outputDirectory)
    const filesByName = new Map(files.map((file) => [path.basename(file), file]))
    for (const file of files.filter((candidate) => candidate.toLowerCase().endsWith('.png'))) {
      const key = candidateKey(path.basename(file))
      if (key) await addCandidate(candidates, key, file)
    }
    for (const manifest of files.filter((file) => file.toLowerCase().endsWith('.json'))) {
      let value
      try { value = JSON.parse(await readFile(manifest, 'utf8')) } catch { continue }
      for (const mapping of manifestMappings(value, filesByName)) {
        await addCandidate(candidates, mapping.key, mapping.file)
      }
    }
  }

  if (!candidates.size) {
    throw new Error('测试结果中没有 baseline-candidate__*.png；请使用 APPLE_RECORD_PIXEL_BASELINES=1 运行原生测试')
  }
  const baselineRoot = path.join(projectRoot, 'apple-client', 'UITests', 'Baselines')
  for (const [key, candidate] of [...candidates].sort(([left], [right]) => left.localeCompare(right))) {
    const destination = path.join(baselineRoot, `${key}.png`)
    if (approve) {
      await copyFile(candidate.file, destination)
      console.log(`已批准：${path.relative(projectRoot, destination)} (${candidate.sha256.slice(0, 12)})`)
    } else {
      console.log(`待批准：${key}.png (${candidate.sha256.slice(0, 12)})`)
    }
  }
  if (!approve) console.log('审核全部候选截图后，追加 --approve 才会写入批准基线。')
} finally {
  await rm(temporaryRoot, { recursive: true, force: true })
}

async function addCandidate(target, key, file) {
  const content = await readFile(file)
  const sha256 = createHash('sha256').update(content).digest('hex')
  const previous = target.get(key)
  if (previous && previous.sha256 !== sha256) throw new Error(`同一基线名称出现不同截图：${key}`)
  target.set(key, { file, sha256 })
}

function candidateKey(value) {
  return value.match(/baseline-candidate__([a-z0-9_.-]+)\.png/i)?.[1] ?? null
}

function manifestMappings(value, filesByName) {
  const mappings = []
  visit(value)
  return mappings

  function visit(node) {
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    if (!node || typeof node !== 'object') return
    const strings = Object.values(node).filter((candidate) => typeof candidate === 'string')
    const key = strings.map(candidateKey).find(Boolean)
    const file = strings.map((candidate) => filesByName.get(path.basename(candidate))).find(Boolean)
    if (key && file) mappings.push({ key, file })
    Object.values(node).forEach(visit)
  }
}

async function collectResultBundles(root) {
  const entries = await readdir(root, { withFileTypes: true })
  const bundles = []
  for (const entry of entries) {
    const child = path.join(root, entry.name)
    if (entry.isDirectory() && entry.name.endsWith('.xcresult')) bundles.push(child)
    else if (entry.isDirectory()) bundles.push(...await collectResultBundles(child))
  }
  return bundles.sort()
}

async function collectFiles(root) {
  const entries = await readdir(root, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const child = path.join(root, entry.name)
    if (entry.isDirectory()) files.push(...await collectFiles(child))
    else if (entry.isFile()) files.push(child)
  }
  return files
}
