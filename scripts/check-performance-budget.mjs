import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { gzipSync } from 'node:zlib'

const projectRoot = path.resolve(import.meta.dirname, '..')
const distRoot = path.join(projectRoot, 'dist')
const budget = JSON.parse(await readFile(path.join(projectRoot, 'performance-budget.json'), 'utf8'))
const html = await readFile(path.join(distRoot, 'index.html'), 'utf8').catch(() => {
  throw new Error('缺少 dist/index.html；性能预算应在 Vite 构建后执行')
})
function normalizeAssetPath(value) {
  return path.posix.normalize(`${value}`.replace(/^\.\//, '').replace(/^\//, ''))
}

const gateAssetPaths = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
  .map((match) => normalizeAssetPath(match[1]))
  .filter((value, index, values) => values.indexOf(value) === index)

if (!gateAssetPaths.length) throw new Error('没有从 dist/index.html 找到登录壳 JS/CSS 资源')

async function loadResource(assetPath) {
  const filePath = path.join(distRoot, assetPath.replace(/^\//, ''))
  const [metadata, content] = await Promise.all([stat(filePath), readFile(filePath)])
  return { assetPath, bytes: metadata.size, content, gzipBytes: gzipSync(content).byteLength }
}

const gateResources = await Promise.all(gateAssetPaths.map(loadResource))

// 中文注释：AccessGate 解锁后会立即预加载 AuthenticatedApp 的依赖闭包；只看 index.html
// 会把登录壳误当成业务首屏。这里解析 Vite 的依赖映射，把真实解锁首屏纳入同一门禁。
function authenticatedDependencyPaths(resources) {
  const authenticatedImports = resources
    .filter((item) => item.assetPath.endsWith('.js'))
    .flatMap((resource) => {
      const source = resource.content.toString('utf8')
      return [...source.matchAll(/import\(([`'"])(\.\/AuthenticatedApp-[^`'"]+\.js)\1\)/g)]
        .map((match) => ({ resource, source, relativePath: match[2] }))
    })
  if (authenticatedImports.length !== 1) {
    throw new Error(
      authenticatedImports.length
        ? `登录壳产物包含 ${authenticatedImports.length} 个 AuthenticatedApp 入口，无法确定业务首屏依赖闭包`
        : '无法从登录壳产物定位 AuthenticatedApp 及其依赖闭包；Vite 产物格式可能已变化，拒绝按不完整口径放行',
    )
  }

  const [{ resource, source, relativePath }] = authenticatedImports
  const mapMatch = source.match(/m\.f\|\|\(m\.f=(\[[^\]]*\])\)/)
  if (!mapMatch) {
    throw new Error(`已找到 AuthenticatedApp，但无法解析 Vite 依赖映射：${resource.assetPath}`)
  }
  let dependencyMap
  try {
    dependencyMap = JSON.parse(mapMatch[1])
  } catch {
    throw new Error(`AuthenticatedApp 的 Vite 依赖映射不是有效 JSON：${resource.assetPath}`)
  }
  const importMatch = source.match(
    /import\(([`'"])(\.\/AuthenticatedApp-[^`'"]+\.js)\1\)[\s\S]{0,1200}?__vite__mapDeps\((\[[\d,\s]*\])\)/,
  )
  if (!importMatch) {
    throw new Error(`已找到 AuthenticatedApp，但无法解析其依赖闭包：${resource.assetPath}`)
  }
  let dependencyIndexes
  try {
    dependencyIndexes = JSON.parse(importMatch[3])
  } catch {
    throw new Error(`AuthenticatedApp 依赖闭包不是有效 JSON：${resource.assetPath}`)
  }
  if (!dependencyIndexes.length) {
    throw new Error(`AuthenticatedApp 依赖闭包为空：${resource.assetPath}`)
  }
  const authenticatedAppPath = normalizeAssetPath(
    path.posix.join(path.posix.dirname(resource.assetPath), relativePath),
  )
  const dependencies = dependencyIndexes.map((index) => {
    const dependencyPath = dependencyMap[index]
    if (typeof dependencyPath !== 'string') {
      throw new Error(`AuthenticatedApp 依赖映射索引无效：${resource.assetPath}#${index}`)
    }
    return normalizeAssetPath(path.posix.join(path.posix.dirname(resource.assetPath), dependencyPath))
  })
  if (!dependencies.includes(authenticatedAppPath)) {
    throw new Error(`AuthenticatedApp 依赖闭包未包含入口产物：${authenticatedAppPath}`)
  }
  // 中文注释：产物格式漂移时宁可中止构建，也不能退回只统计登录壳、让业务首屏预算假通过。
  return [...new Set(dependencies)]
}

const applicationAssetPaths = [...new Set([
  ...gateAssetPaths,
  ...authenticatedDependencyPaths(gateResources),
])]
const applicationResources = await Promise.all(applicationAssetPaths.map(loadResource))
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
// 字体是否真正下载取决于系统字体与文本；单独记录首屏 CSS 声明的潜在下载量，不混作 JS/CSS 请求。
const initialFontPaths = [...new Set(applicationResources.filter((item) => item.assetPath.endsWith('.css')).flatMap((item) =>
  [...item.content.toString('utf8').matchAll(/url\(\s*["']?([^\s)"']+\.(?:woff2?|ttf|otf))(?:[?#][^\s)"']*)?["']?\s*\)/gi)]
    .map((match) => normalizeAssetPath(match[1].startsWith('/') ? match[1] : path.posix.join(path.posix.dirname(item.assetPath), match[1])))))]
const initialFonts = initialFontPaths.map((assetPath) => {
  const asset = assetReport.find((item) => item.path === assetPath)
  if (!asset) throw new Error(`首屏字体资源不存在：${assetPath}`)
  return { assetPath, bytes: asset.bytes }
})
const initialFontBytes = initialFonts.reduce((sum, item) => sum + item.bytes, 0)
await writeFile(path.join(distRoot, 'bundle-report.json'), `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  budget,
  initialFonts,
  initialFontBytes,
  distTotalBytes,
  distFileCount: distReport.length,
  assetTotalBytes,
  pdfJsAssetBytes,
  gate: gateResources.map(({ assetPath, bytes, gzipBytes }) => ({ assetPath, bytes, gzipBytes })),
  authenticatedApplication: applicationResources
    .map(({ assetPath, bytes, gzipBytes }) => ({ assetPath, bytes, gzipBytes })),
  assets: assetReport,
}, null, 2)}\n`)
function resourceTotals(resources) {
  return resources.reduce((result, resource) => ({
    bytes: result.bytes + resource.bytes,
    gzipBytes: result.gzipBytes + resource.gzipBytes,
  }), { bytes: 0, gzipBytes: 0 })
}

const gateTotals = resourceTotals(gateResources)
const totals = resourceTotals(applicationResources)
const gateJavaScript = gateResources.filter((item) => item.assetPath.endsWith('.js'))
const gateCss = gateResources.filter((item) => item.assetPath.endsWith('.css'))
const entryJavaScript = applicationResources.filter((item) => item.assetPath.endsWith('.js'))
const entryCss = applicationResources.filter((item) => item.assetPath.endsWith('.css'))
const checks = [
  ['登录壳 JavaScript', gateJavaScript.reduce((sum, item) => sum + item.bytes, 0), budget.gateJavaScriptBytes],
  ['登录壳 JavaScript gzip', gateJavaScript.reduce((sum, item) => sum + item.gzipBytes, 0), budget.gateJavaScriptGzipBytes],
  ['登录壳 CSS', gateCss.reduce((sum, item) => sum + item.bytes, 0), budget.gateCssBytes],
  ['登录壳 CSS gzip', gateCss.reduce((sum, item) => sum + item.gzipBytes, 0), budget.gateCssGzipBytes],
  ['登录壳总大小', gateTotals.bytes, budget.gateTotalBytes],
  ['登录壳总 gzip', gateTotals.gzipBytes, budget.gateTotalGzipBytes],
  ['登录壳请求数', gateResources.length, budget.gateRequestCount],
  ['业务首屏 JavaScript', entryJavaScript.reduce((sum, item) => sum + item.bytes, 0), budget.entryJavaScriptBytes],
  ['业务首屏 JavaScript gzip', entryJavaScript.reduce((sum, item) => sum + item.gzipBytes, 0), budget.entryJavaScriptGzipBytes],
  ['业务首屏 CSS', entryCss.reduce((sum, item) => sum + item.bytes, 0), budget.entryCssBytes],
  ['业务首屏 CSS gzip', entryCss.reduce((sum, item) => sum + item.gzipBytes, 0), budget.entryCssGzipBytes],
  ['业务首屏总大小', totals.bytes, budget.initialTotalBytes],
  ['业务首屏总 gzip', totals.gzipBytes, budget.initialTotalGzipBytes],
  ['业务首屏请求数', applicationResources.length, budget.initialRequestCount],
  ['首屏潜在字体下载大小', initialFontBytes, budget.initialFontBytes],
  ['首屏潜在字体请求数', initialFonts.length, budget.initialFontRequestCount],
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
