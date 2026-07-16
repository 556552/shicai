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
const entryScript = assetNames.find((name) => /^index-[\w-]+\.js$/.test(name))

if (!memoryChunk) throw new Error('记忆工作区必须生成独立按需分包。')
if (!entryScript) throw new Error('无法定位首屏 JavaScript 产物。')

const entrySource = readFileSync(join(assetDirectory, entryScript), 'utf8')
if (entrySource.includes('自适应记忆曲线') || entrySource.includes('暂时没有难记项')) {
  throw new Error('记忆面板代码不应进入首屏 JavaScript。')
}

console.log('Lazy feature chunk check passed.')
