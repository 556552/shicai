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
const dynamicBackgroundChunk = assetNames.find((name) => /^FullscreenDynamicBackground-[\w-]+\.js$/.test(name))
const spreadsheetChunk = assetNames.find((name) => /^browser-[\w-]+\.js$/.test(name))
const baziChunk = assetNames.find((name) => /^baziWorkspace-[\w-]+\.js$/.test(name))
const documentImportCss = assetNames.find((name) => /^DocumentImportDialog-[\w-]+\.css$/.test(name))
const presentationCss = assetNames.find((name) => /^apple-effects-[\w-]+\.css$/.test(name))
const entryScript = assetNames.find((name) => /^index-[\w-]+\.js$/.test(name))

if (!memoryChunk) throw new Error('记忆工作区必须生成独立按需分包。')
if (!backgroundsChunk) throw new Error('背景工作区必须生成独立按需分包。')
if (!settingsChunk) throw new Error('系统设置必须生成独立按需分包。')
if (!dynamicBackgroundChunk) throw new Error('全屏动态背景必须生成独立按需分包。')
if (!spreadsheetChunk) throw new Error('电子表格解析器必须生成独立按需分包。')
if (!baziChunk) throw new Error('生辰排盘工作区必须生成独立按需分包。')
if (!documentImportCss) throw new Error('文档导入样式必须生成独立按需分包。')
if (!presentationCss) throw new Error('全屏与背景库样式必须生成独立按需分包。')
if (!entryScript) throw new Error('无法定位首屏 JavaScript 产物。')

if (indexHtml.includes(documentImportCss)) throw new Error('首屏不应预加载文档导入样式。')
if (indexHtml.includes(presentationCss)) throw new Error('首屏不应预加载全屏与背景库样式。')
if (indexHtml.includes(spreadsheetChunk)) throw new Error('首屏不应预加载电子表格解析器。')
if (readFileSync(join(assetDirectory, documentImportCss)).byteLength > 40_000) {
  throw new Error('文档导入样式分包超过 40KB。')
}
if (readFileSync(join(assetDirectory, presentationCss)).byteLength > 55_000) {
  throw new Error('全屏与背景库样式分包超过 55KB。')
}

const baziSource = readFileSync(join(assetDirectory, baziChunk), 'utf8')
if (Buffer.byteLength(baziSource) > 100_000) {
  throw new Error('生辰排盘首屏分包超过 100KB；历法事实数据应在用户开始计算后再加载。')
}
if (baziSource.includes('moment-timezone') || baziSource.includes('lunar-javascript')) {
  throw new Error('生辰排盘首屏不应同步包含完整时区或天文历法数据。')
}

const entrySource = readFileSync(join(assetDirectory, entryScript), 'utf8')
const dynamicBackgroundSource = readFileSync(join(assetDirectory, dynamicBackgroundChunk), 'utf8')
if (!dynamicBackgroundSource.includes('uniform sampler2D u_flow')) {
  throw new Error('全屏动态背景分包缺少预期的着色器运行时。')
}
if (Buffer.byteLength(dynamicBackgroundSource) > 40_000) {
  throw new Error('全屏动态背景分包超过 40KB。')
}
if (readFileSync(join(assetDirectory, spreadsheetChunk)).byteLength > 50_000) {
  throw new Error('电子表格解析器分包超过 50KB。')
}
if (entrySource.includes('uniform sampler2D u_flow')) {
  throw new Error('全屏动态背景着色器不应进入首屏 JavaScript。')
}
if (entrySource.includes('批量撤销') || entrySource.includes('异地备份状态')) {
  throw new Error('备份与治理面板不应进入首屏 JavaScript。')
}
if (entrySource.includes('createSvgTag') || entrySource.includes('qrcode')) {
  throw new Error('系统设置二维码生成器不应进入首屏 JavaScript。')
}
if (entrySource.includes('自适应记忆曲线') || entrySource.includes('暂时没有难记项')) {
  throw new Error('记忆面板代码不应进入首屏 JavaScript。')
}
if (entrySource.includes('模板、自动化与数据治理') || entrySource.includes('全局标签管理')) {
  throw new Error('系统设置与治理工具不应进入首屏 JavaScript。')
}
if (entrySource.includes('背景库摘要')) throw new Error('背景工作区页面不应进入首屏 JavaScript。')

console.log('Lazy feature chunk check passed.')
