import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

const projectRoot = path.resolve(import.meta.dirname, '..')
const distRoot = path.join(projectRoot, 'dist')
const budget = JSON.parse(await readFile(path.join(projectRoot, 'performance-budget.json'), 'utf8'))
const html = await readFile(path.join(distRoot, 'index.html'), 'utf8').catch(() => {
  throw new Error('缺少 dist/index.html；性能预算应在 Vite 构建后执行')
})
const assetPaths = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
  .map((match) => match[1])
  .filter((value, index, values) => values.indexOf(value) === index)

if (!assetPaths.length) throw new Error('没有从 dist/index.html 找到首屏 JS/CSS 资源')

const resources = await Promise.all(assetPaths.map(async (assetPath) => {
  const filePath = path.join(distRoot, assetPath.replace(/^\//, ''))
  const [metadata, content] = await Promise.all([stat(filePath), readFile(filePath)])
  return { assetPath, bytes: metadata.size, gzipBytes: gzipSync(content).byteLength }
}))
const assetRoot = path.join(distRoot, 'assets')
const assetNames = await readdir(assetRoot, { recursive: true })
const assetReport = (await Promise.all(assetNames
  .filter((name) => !/\.(?:br|gz)$/.test(name))
  .map(async (name) => {
    const metadata = await stat(path.join(assetRoot, name))
    return metadata.isFile() ? { path: `assets/${name}`, bytes: metadata.size } : null
  })))
  .filter(Boolean)
  .sort((left, right) => right.bytes - left.bytes || left.path.localeCompare(right.path))
const assetTotalBytes = assetReport.reduce((sum, item) => sum + item.bytes, 0)
const distNames = await readdir(distRoot, { recursive: true })
const distReport = (await Promise.all(distNames
  .filter((name) => name !== 'bundle-report.json' && !/\.(?:br|gz)$/.test(name))
  .map(async (name) => {
    const metadata = await stat(path.join(distRoot, name))
    return metadata.isFile() ? { path: name, bytes: metadata.size } : null
  })))
  .filter(Boolean)
  .sort((left, right) => right.bytes - left.bytes || left.path.localeCompare(right.path))
const distTotalBytes = distReport.reduce((sum, item) => sum + item.bytes, 0)
const pdfJsAssetBytes = distReport
  .filter((item) => item.path.startsWith('pdfjs/'))
  .reduce((sum, item) => sum + item.bytes, 0)
const blockingFontAssets = (await Promise.all(assetReport
  .filter((item) => item.path.endsWith('.css'))
  .map(async (item) => /font-display\s*:\s*block/i.test(await readFile(path.join(distRoot, item.path), 'utf8')) ? item.path : null)))
  .filter(Boolean)
await writeFile(path.join(distRoot, 'bundle-report.json'), `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  distTotalBytes,
  distFileCount: distReport.length,
  assetTotalBytes,
  pdfJsAssetBytes,
  assets: assetReport,
}, null, 2)}\n`)
const totals = resources.reduce((result, resource) => ({
  bytes: result.bytes + resource.bytes,
  gzipBytes: result.gzipBytes + resource.gzipBytes,
}), { bytes: 0, gzipBytes: 0 })
const entryJavaScript = resources.filter((item) => item.assetPath.endsWith('.js'))
const entryCss = resources.filter((item) => item.assetPath.endsWith('.css'))
const checks = [
  ['首屏 JavaScript', entryJavaScript.reduce((sum, item) => sum + item.bytes, 0), budget.entryJavaScriptBytes],
  ['首屏 JavaScript gzip', entryJavaScript.reduce((sum, item) => sum + item.gzipBytes, 0), budget.entryJavaScriptGzipBytes],
  ['首屏 CSS', entryCss.reduce((sum, item) => sum + item.bytes, 0), budget.entryCssBytes],
  ['首屏 CSS gzip', entryCss.reduce((sum, item) => sum + item.gzipBytes, 0), budget.entryCssGzipBytes],
  ['首屏总大小', totals.bytes, budget.initialTotalBytes],
  ['首屏总 gzip', totals.gzipBytes, budget.initialTotalGzipBytes],
  ['首屏请求数', resources.length, budget.initialRequestCount],
  ['产物总大小（含 PDF 运行时）', distTotalBytes, budget.distTotalBytes],
  ['产物文件数', distReport.length, budget.distFileCount],
  ['产物总大小', assetTotalBytes, budget.assetTotalBytes],
  ['PDF 运行时大小', pdfJsAssetBytes, budget.pdfJsAssetBytes],
  ['单产物大小', assetReport[0]?.bytes ?? 0, budget.singleAssetBytes],
  ['匿名 chunk 大小', Math.max(0, ...assetReport.filter((item) => /\/chunk-[^/]+\.js$/.test(item.path)).map((item) => item.bytes)), budget.anonymousChunkBytes],
]
const failures = checks.filter(([, actual, maximum]) => actual > maximum)
for (const [label, actual, maximum] of checks) console.log(`${label}: ${actual} / ${maximum}`)
if (failures.length) throw new Error(`性能预算超限：${failures.map(([label]) => label).join('、')}`)
console.log(`阻塞字体样式: ${blockingFontAssets.length} / 0`)
if (blockingFontAssets.length) throw new Error(`存在 font-display:block：${blockingFontAssets.join('、')}`)
