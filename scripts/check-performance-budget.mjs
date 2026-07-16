import { readFile, stat } from 'node:fs/promises'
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
]
const failures = checks.filter(([, actual, maximum]) => actual > maximum)
for (const [label, actual, maximum] of checks) console.log(`${label}: ${actual} / ${maximum}`)
if (failures.length) throw new Error(`性能预算超限：${failures.map(([label]) => label).join('、')}`)
