import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const indexHtml = readFileSync('dist/index.html', 'utf8')
const preloadedFeatures = (indexHtml.match(/<link\b[^>]*\brel="modulepreload"[^>]*>/g) ?? [])
  .filter((tag) => /(?:mermaid|shiki|markdown|react-markdown|remark-gfm|pdf)/i.test(tag))

if (preloadedFeatures.length) {
  throw new Error(`首屏不应预加载按需功能资源：${preloadedFeatures.join(', ')}`)
}

const assetDirectory = 'dist/assets'
const assetNames = readdirSync(assetDirectory)
const memoryChunk = assetNames.find((name) => /^memoryWorkspace-[\w-]+\.js$/.test(name))
const backgroundsChunk = assetNames.find((name) => /^backgroundsWorkspacePage-[\w-]+\.js$/.test(name))
const settingsChunk = assetNames.find((name) => /^systemSettingsDialog-[\w-]+\.js$/.test(name))
const baziChunk = assetNames.find((name) => /^baziWorkspace-[\w-]+\.js$/.test(name))
const documentImportCss = assetNames.find((name) => /^DocumentImportDialog-[\w-]+\.css$/.test(name))
const entryScript = assetNames.find((name) => /^index-[\w-]+\.js$/.test(name))

if (!memoryChunk) throw new Error('记忆工作区必须生成独立按需分包。')
if (!backgroundsChunk) throw new Error('背景工作区必须生成独立按需分包。')
if (!settingsChunk) throw new Error('系统设置必须生成独立按需分包。')
if (!baziChunk) throw new Error('生辰排盘工作区必须生成独立按需分包。')
if (!documentImportCss) throw new Error('文档导入样式必须生成独立按需分包。')
if (!entryScript) throw new Error('无法定位首屏 JavaScript 产物。')

if (indexHtml.includes(documentImportCss)) throw new Error('首屏不应预加载文档导入样式。')
if (readFileSync(join(assetDirectory, documentImportCss)).byteLength > 40_000) {
  throw new Error('文档导入样式分包超过 40KB。')
}

const baziSource = readFileSync(join(assetDirectory, baziChunk), 'utf8')
if (Buffer.byteLength(baziSource) > 100_000) {
  throw new Error('生辰排盘首屏分包超过 100KB；历法事实数据应在用户开始计算后再加载。')
}
if (baziSource.includes('moment-timezone') || baziSource.includes('lunar-javascript')) {
  throw new Error('生辰排盘首屏不应同步包含完整时区或天文历法数据。')
}

const entrySource = readFileSync(join(assetDirectory, entryScript), 'utf8')
if (entrySource.includes('自适应记忆曲线') || entrySource.includes('暂时没有难记项')) {
  throw new Error('记忆面板代码不应进入首屏 JavaScript。')
}
if (entrySource.includes('模板、自动化与数据治理') || entrySource.includes('全局标签管理')) {
  throw new Error('系统设置与治理工具不应进入首屏 JavaScript。')
}
if (entrySource.includes('背景库摘要')) throw new Error('背景工作区页面不应进入首屏 JavaScript。')

console.log('Lazy feature chunk check passed.')
