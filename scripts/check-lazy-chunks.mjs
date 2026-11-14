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
const dynamicBackgroundChunk = assetNames.find((name) => /^(?:FullscreenDynamicBackground|resultFullscreenDialog)-[\w-]+\.js$/.test(name))
const commandPaletteChunk = assetNames.find((name) => /^commandPaletteDialog-[\w-]+\.js$/.test(name))
const quoteManagerChunk = assetNames.find((name) => /^quoteManagerDialog-[\w-]+\.js$/.test(name))
const sharedDialogsChunk = assetNames.find((name) => /^dialogs-[\w-]+\.js$/.test(name))
const importReportChunk = assetNames.find((name) => /^importReportDialog-[\w-]+\.js$/.test(name))
const materialDetailChunk = assetNames.find((name) => /^materialDetailDialog-[\w-]+\.js$/.test(name))
const memoryDialogsChunk = assetNames.find((name) => /^memoryDialogs-[\w-]+\.js$/.test(name))
const resultViewChunk = assetNames.find((name) => /^resultView-[\w-]+\.js$/.test(name))
const spreadsheetChunk = assetNames.find((name) => /^browser-[\w-]+\.js$/.test(name))
const baziChunk = assetNames.find((name) => /^baziWorkspace-[\w-]+\.js$/.test(name))
const documentImportCss = assetNames.find((name) => /^DocumentImportDialog-[\w-]+\.css$/.test(name))
const presentationCss = assetNames.find((name) => /^apple-effects-[\w-]+\.css$/.test(name))
const feedbackCenterCss = assetNames.find((name) => /^feedbackCenter-[\w-]+\.css$/.test(name))
const behaviorMechanismCss = assetNames.find((name) => /^behaviorMechanismExplorer-[\w-]+\.css$/.test(name))
const entryScript = assetNames.find((name) => /^index-[\w-]+\.js$/.test(name))

if (!memoryChunk) throw new Error('记忆工作区必须生成独立按需分包。')
if (!backgroundsChunk) throw new Error('背景工作区必须生成独立按需分包。')
if (!settingsChunk) throw new Error('系统设置必须生成独立按需分包。')
if (!dynamicBackgroundChunk) throw new Error('全屏动态背景必须生成独立按需分包。')
if (!commandPaletteChunk) throw new Error('命令面板必须生成独立按需分包。')
if (!quoteManagerChunk) throw new Error('语录管理必须生成独立按需分包。')
if (!sharedDialogsChunk || !importReportChunk || !materialDetailChunk || !memoryDialogsChunk) {
  throw new Error('低频确认、导入、详情与记忆弹层必须保持按需分包。')
}
if (!resultViewChunk) throw new Error('结果排版引擎必须生成独立按需分包。')
if (!spreadsheetChunk) throw new Error('电子表格解析器必须生成独立按需分包。')
if (!baziChunk) throw new Error('生辰排盘工作区必须生成独立按需分包。')
if (!documentImportCss) throw new Error('文档导入样式必须生成独立按需分包。')
if (!presentationCss) throw new Error('全屏与背景库样式必须生成独立按需分包。')
if (!feedbackCenterCss) throw new Error('反馈中心样式必须生成独立按需分包。')
if (!behaviorMechanismCss) throw new Error('行为机制库样式必须生成独立按需分包。')
if (!entryScript) throw new Error('无法定位首屏 JavaScript 产物。')

if (indexHtml.includes(documentImportCss)) throw new Error('首屏不应预加载文档导入样式。')
if (indexHtml.includes(presentationCss)) throw new Error('首屏不应预加载全屏与背景库样式。')
if (indexHtml.includes(feedbackCenterCss)) throw new Error('首屏不应预加载反馈中心样式。')
if (indexHtml.includes(behaviorMechanismCss)) throw new Error('首屏不应预加载行为机制库样式。')
if (indexHtml.includes(spreadsheetChunk)) throw new Error('首屏不应预加载电子表格解析器。')
if (indexHtml.includes(resultViewChunk)) throw new Error('首屏不应预加载结果排版引擎。')
// 中文注释：2026-10-29 按维护者授权校准四项分包预算，实测依据见性能治理文档；其他门禁不变。
if (readFileSync(join(assetDirectory, documentImportCss)).byteLength > 52_000) {
  throw new Error('文档导入样式分包超过 52KB。')
}
if (readFileSync(join(assetDirectory, presentationCss)).byteLength > 62_000) {
  throw new Error('全屏与背景库样式分包超过 62KB。')
}
if (readFileSync(join(assetDirectory, feedbackCenterCss)).byteLength > 45_000) {
  throw new Error('反馈中心样式分包超过 45KB。')
}
if (readFileSync(join(assetDirectory, behaviorMechanismCss)).byteLength > 18_000) {
  throw new Error('行为机制库样式分包超过 18KB。')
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
// 中文注释：2026-10-31 按维护者授权为全屏临时标记校准单项预算，实测依据见性能治理文档。
if (Buffer.byteLength(dynamicBackgroundSource) > 52_000) {
  throw new Error('全屏动态背景分包超过 52KB。')
}
if (readFileSync(join(assetDirectory, spreadsheetChunk)).byteLength > 50_000) {
  throw new Error('电子表格解析器分包超过 50KB。')
}
if (readFileSync(join(assetDirectory, resultViewChunk)).byteLength > 60_000) {
  throw new Error('结果排版引擎分包超过 60KB。')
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
if (entrySource.includes('展示失败，已切换原文')) throw new Error('结果排版引擎不应进入首屏 JavaScript。')
if (entrySource.includes('随机语录管理') || entrySource.includes('输入命令、素材库或搜索词')) {
  throw new Error('低频语录管理或命令面板视图不应进入首屏 JavaScript。')
}

for (const [name, maximum] of [
  [commandPaletteChunk, 9_000],
  // 分页防循环、离线覆盖和失败重试都属于语录管理本身；拆成二次请求不会减少总传输量。
  // 2026-11-03 经维护者授权保留排序功能的发布余量，实测依据见性能治理文档。
  [quoteManagerChunk, 20_500],
  [sharedDialogsChunk, 15_000],
  [importReportChunk, 12_000],
  // 2026-11-15 经维护者授权保留正文目录与焦点修复，实测依据见性能治理文档。
  [materialDetailChunk, 46_000],
  [memoryDialogsChunk, 15_000],
]) {
  if (readFileSync(join(assetDirectory, name)).byteLength > maximum) {
    throw new Error(`${name} 超过低频功能分包预算 ${maximum} bytes。`)
  }
}

/*
 * Worker 产物不得把依赖内联进去。
 *
 * Vite 的 worker.format 默认是 iife，而 iife 不支持代码分割——Worker 里的动态 import 会被整体内联。
 * 代码高亮 Worker 因此一度打成 2117KB（全部 Shiki 语言包），pdfRenderWorker 也内联了 432KB 的 pdfjs。
 * 它们本该只是薄薄一层调度代码，真正的依赖走共享 chunk 按需加载。
 *
 * 这条断言盯住那个配置：一旦 worker.format 被改回 iife，或者新 Worker 静态引入了大依赖，产物立刻超标。
 */
const WORKER_SHELL_MAX_BYTES = 64_000
for (const name of readdirSync(assetDirectory)) {
  if (!/Worker-[^.]+\.js$/.test(name)) continue
  const bytes = readFileSync(join(assetDirectory, name)).byteLength
  if (bytes <= WORKER_SHELL_MAX_BYTES) continue
  throw new Error(
    `${name} 有 ${bytes} bytes，超过 Worker 外壳预算 ${WORKER_SHELL_MAX_BYTES} bytes。` +
    'Worker 只该是调度层，依赖应经共享 chunk 按需加载；请确认 vite.config 的 worker.format 仍为 es，' +
    '以及 Worker 没有静态引入大依赖。',
  )
}

console.log('Lazy feature chunk check passed.')
