import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

const distDir = path.resolve('dist')
const DEFAULT_RANGE_CHUNK_BYTES = 16 * 1024 * 1024
const buildInfo = JSON.parse(await readFile(path.join(distDir, 'build-info.json'), 'utf8'))
if (!buildInfo.buildId || !buildInfo.revision || !buildInfo.sourceFingerprint) {
  throw new Error('前端构建身份不完整')
}

const assetNames = await readdir(path.join(distDir, 'assets'))
const importAssets = assetNames.filter((name) => /^(?:DocumentImportDialog|pdfDocumentLoader|pdfRenderWorker)-.*\.js$/.test(name))
if (!importAssets.some((name) => name.startsWith('DocumentImportDialog-'))) {
  throw new Error('缺少文档导入独立构建产物')
}
if (!importAssets.some((name) => name.startsWith('pdfRenderWorker-'))) {
  throw new Error('缺少 PDF 离屏渲染 Worker 构建产物')
}

const source = (await Promise.all(importAssets.map((name) => readFile(path.join(distDir, 'assets', name), 'utf8')))).join('\n')
for (const forbidden of ['104857600', '314572800', '545259520', '398458880']) {
  if (source.includes(forbidden)) throw new Error(`文档导入产物仍包含历史容量上限：${forbidden}`)
}
if (!source.includes('disableAutoFetch')) throw new Error('PDF 按需分段读取未进入构建产物')
if (!source.includes('OffscreenCanvas')) throw new Error('PDF 离屏渲染未进入构建产物')

const [composeSource, envExampleSource, operationsSource, policySource, appSupportSource] = await Promise.all([
  readFile('docker-compose.yml', 'utf8'),
  readFile('.env.example', 'utf8'),
  readFile('docs/operations.md', 'utf8'),
  readFile('server/runtime/import-policy.mjs', 'utf8'),
  readFile('src/modules/appSupport.ts', 'utf8'),
])
const rangeChunkContracts = [
  [composeSource, `DOCUMENT_IMPORT_RANGE_CHUNK_BYTES:-${DEFAULT_RANGE_CHUNK_BYTES}`],
  [envExampleSource, `DOCUMENT_IMPORT_RANGE_CHUNK_BYTES=${DEFAULT_RANGE_CHUNK_BYTES}`],
  [operationsSource, '默认 16 MiB'],
  [policySource, "'DOCUMENT_IMPORT_RANGE_CHUNK_BYTES', 16 * 1024 * 1024"],
  [appSupportSource, 'rangeChunkBytes: 16 * 1024 * 1024'],
]
for (const [contractSource, expected] of rangeChunkContracts) {
  if (!contractSource.includes(expected)) throw new Error(`PDF 分段读取默认值不一致：缺少 ${expected}`)
}

console.log(`文档导入产物校验通过：${buildInfo.buildId}`)
