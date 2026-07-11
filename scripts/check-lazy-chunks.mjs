import { readFileSync } from 'node:fs'

const indexHtml = readFileSync('dist/index.html', 'utf8')
const preloadedFeatures = (indexHtml.match(/<link\b[^>]*\brel="modulepreload"[^>]*>/g) ?? [])
  .filter((tag) => /(?:mermaid|shiki|markdown|react-markdown|remark-gfm|pdf)/i.test(tag))

if (preloadedFeatures.length) {
  throw new Error(`首屏不应预加载按需功能资源：${preloadedFeatures.join(', ')}`)
}

console.log('Lazy feature chunk check passed.')
