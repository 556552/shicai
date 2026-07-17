import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

const distDir = path.resolve('dist')
const buildInfo = JSON.parse(await readFile(path.join(distDir, 'build-info.json'), 'utf8'))
if (!buildInfo.buildId || !buildInfo.revision || !buildInfo.sourceFingerprint) {
  throw new Error('前端构建身份不完整')
}

const assetNames = await readdir(path.join(distDir, 'assets'))
const importAssets = assetNames.filter((name) => /^(?:DocumentImportDialog|pdfDocumentLoader)-.*\.js$/.test(name))
if (!importAssets.some((name) => name.startsWith('DocumentImportDialog-'))) {
  throw new Error('缺少文档导入独立构建产物')
}

const source = (await Promise.all(importAssets.map((name) => readFile(path.join(distDir, 'assets', name), 'utf8')))).join('\n')
for (const forbidden of ['104857600', '314572800', '545259520', '398458880']) {
  if (source.includes(forbidden)) throw new Error(`文档导入产物仍包含历史容量上限：${forbidden}`)
}
if (!source.includes('disableAutoFetch')) throw new Error('PDF 按需分段读取未进入构建产物')

console.log(`文档导入产物校验通过：${buildInfo.buildId}`)
