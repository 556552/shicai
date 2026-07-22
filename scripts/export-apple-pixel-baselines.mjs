import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argumentsList = process.argv.slice(2)
const approve = argumentsList.includes('--approve')
const sourcePath = positionalArguments(argumentsList)[0]
if (!sourcePath) throw new Error(approve ? '请提供已导出的像素基线审核目录' : '请提供包含 .xcresult 的测试结果目录')

if (approve) {
  await approveReview(path.resolve(sourcePath))
} else {
  await exportReview(path.resolve(sourcePath))
}

async function exportReview(sourceRoot) {
  const resultBundles = await collectResultBundles(sourceRoot)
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
    const gitCommit = git(['rev-parse', 'HEAD'])
    const requestedOutput = optionValue(argumentsList, '--output')
    const generatedAt = new Date().toISOString()
    const reviewRoot = path.resolve(requestedOutput ?? path.join(
      projectRoot,
      'build',
      'apple-pixel-baseline-review',
      `${gitCommit.slice(0, 12)}-${generatedAt.replaceAll(/[:.]/g, '-')}`,
    ))
    const candidateRoot = path.join(reviewRoot, 'candidates')
    await mkdir(candidateRoot, { recursive: true })
    const records = []
    for (const [key, candidate] of [...candidates].sort(([left], [right]) => left.localeCompare(right))) {
      const file = `candidates/${key}.png`
      await copyFile(candidate.file, path.join(reviewRoot, file))
      records.push({ key, file, sha256: candidate.sha256 })
    }
    const manifest = {
      schemaVersion: 1,
      generatedAt,
      gitCommit,
      xcodeVersion: commandOutput('xcodebuild', ['-version']),
      resultBundles: resultBundles.map((bundle) => path.relative(sourceRoot, bundle) || path.basename(bundle)),
      candidates: records,
    }
    await writeFile(path.join(reviewRoot, 'review-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
    await writeFile(path.join(reviewRoot, 'index.html'), reviewHTML(manifest))
    console.log(`已导出 ${records.length} 张待审像素基线：${path.relative(projectRoot, reviewRoot)}`)
    console.log('请逐张检查 index.html；确认后使用 approve:apple-pixel-baselines 并提供 --reviewer 与 --note。')
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true })
  }
}

async function approveReview(reviewRoot) {
  const reviewer = optionValue(argumentsList, '--reviewer')?.trim()
  const note = optionValue(argumentsList, '--note')?.trim()
  if (!reviewer) throw new Error('批准像素基线必须提供 --reviewer')
  if (!note) throw new Error('批准像素基线必须提供 --note，记录设计/产品审核依据')
  const manifestPath = path.join(reviewRoot, 'review-manifest.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  validateReviewManifest(manifest)
  const currentCommit = git(['rev-parse', 'HEAD'])
  if (manifest.gitCommit !== currentCommit) {
    throw new Error(`审核包来自 ${manifest.gitCommit}，当前提交是 ${currentCommit}；请在完全相同的提交上批准`)
  }
  const baselineRoot = path.join(projectRoot, 'apple-client', 'UITests', 'Baselines')
  await mkdir(baselineRoot, { recursive: true })
  const previousManifest = await optionalJSON(path.join(baselineRoot, 'approval-manifest.json'))
  const approvals = new Map((previousManifest?.approvals ?? []).map((entry) => [entry.key, entry]))
  const approvedAt = new Date().toISOString()

  for (const candidate of manifest.candidates) {
    const source = resolveInside(reviewRoot, candidate.file)
    const sha256 = await fileHash(source)
    if (sha256 !== candidate.sha256) throw new Error(`候选截图哈希已变化：${candidate.file}`)
    const file = `${candidate.key}.png`
    await copyFile(source, path.join(baselineRoot, file))
    approvals.set(candidate.key, {
      key: candidate.key,
      file,
      sha256,
      approvedAt,
      reviewer,
      note,
      sourceCommit: manifest.gitCommit,
      sourceXcodeVersion: manifest.xcodeVersion,
    })
    console.log(`已批准：apple-client/UITests/Baselines/${file} (${sha256.slice(0, 12)})`)
  }
  const approvalManifest = {
    schemaVersion: 1,
    updatedAt: approvedAt,
    approvals: [...approvals.values()].sort((left, right) => left.key.localeCompare(right.key)),
  }
  await writeFile(path.join(baselineRoot, 'approval-manifest.json'), `${JSON.stringify(approvalManifest, null, 2)}\n`)
  console.log(`批准记录已写入：apple-client/UITests/Baselines/approval-manifest.json（审核人：${reviewer}）`)
}

async function addCandidate(target, key, file) {
  const sha256 = await fileHash(file)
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

function validateReviewManifest(manifest) {
  if (manifest?.schemaVersion !== 1 || !/^[a-f0-9]{40}$/.test(`${manifest.gitCommit ?? ''}`)) {
    throw new Error('像素基线审核清单格式无效')
  }
  if (!Array.isArray(manifest.candidates) || !manifest.candidates.length) {
    throw new Error('像素基线审核清单没有候选截图')
  }
  const keys = new Set()
  for (const candidate of manifest.candidates) {
    if (!/^[a-z0-9_.-]+$/.test(`${candidate?.key ?? ''}`)
      || candidate.file !== `candidates/${candidate.key}.png`
      || !/^[a-f0-9]{64}$/.test(`${candidate.sha256 ?? ''}`)
      || keys.has(candidate.key)) {
      throw new Error(`像素基线候选记录无效：${candidate?.key ?? 'unknown'}`)
    }
    keys.add(candidate.key)
  }
}

function reviewHTML(manifest) {
  const cards = manifest.candidates.map((candidate) => `    <article><img src="${escapeHTML(candidate.file)}" alt="${escapeHTML(candidate.key)}"><h2>${escapeHTML(candidate.key)}</h2><code>${candidate.sha256}</code></article>`).join('\n')
  return `<!doctype html>
<html lang="zh-Hans">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Apple 像素基线审核 · ${manifest.gitCommit.slice(0, 12)}</title>
  <style>body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;margin:24px;background:#f5f5f7;color:#1d1d1f}header{max-width:920px;margin:0 auto 24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:20px}article{background:#fff;border:1px solid #d2d2d7;border-radius:18px;padding:16px;box-shadow:0 8px 24px rgb(0 0 0/.06)}img{display:block;width:100%;height:auto;border:1px solid #e8e8ed;border-radius:12px}h2{font-size:15px;overflow-wrap:anywhere}code{font-size:11px;overflow-wrap:anywhere;color:#6e6e73}@media(prefers-color-scheme:dark){body{background:#000;color:#f5f5f7}article{background:#1c1c1e;border-color:#38383a}img{border-color:#38383a}code{color:#aeaeb2}}</style>
</head>
<body>
  <header><h1>Apple 像素基线审核</h1><p>提交 <code>${manifest.gitCommit}</code> · ${manifest.candidates.length} 张 · ${escapeHTML(manifest.xcodeVersion)}</p></header>
  <main>
${cards}
  </main>
</body>
</html>`
}

function escapeHTML(value) {
  return `${value ?? ''}`.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function optionValue(argumentsValue, option) {
  const index = argumentsValue.indexOf(option)
  return index >= 0 ? argumentsValue[index + 1] : undefined
}

function positionalArguments(argumentsValue) {
  const optionsWithValues = new Set(['--output', '--reviewer', '--note'])
  const values = []
  for (let index = 0; index < argumentsValue.length; index += 1) {
    const value = argumentsValue[index]
    if (optionsWithValues.has(value)) {
      index += 1
    } else if (!value.startsWith('--')) {
      values.push(value)
    }
  }
  return values
}

function resolveInside(root, relativePath) {
  const resolved = path.resolve(root, relativePath)
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) throw new Error(`候选截图路径越界：${relativePath}`)
  return resolved
}

function git(argumentsValue) {
  return execFileSync('git', argumentsValue, { cwd: projectRoot, encoding: 'utf8' }).trim()
}

function commandOutput(command, argumentsValue) {
  return execFileSync(command, argumentsValue, { encoding: 'utf8' }).trim().replaceAll('\n', ' · ')
}

async function fileHash(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex')
}

async function optionalJSON(file) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch (error) {
    if (error?.code === 'ENOENT') return undefined
    throw error
  }
}

async function collectResultBundles(root) {
  if (path.basename(root).endsWith('.xcresult')) return [root]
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
