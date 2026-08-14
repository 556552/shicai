import { defaultUrlTransform } from 'react-markdown'

export function safeMarkdownUrl(value: string, key = 'href', node?: { tagName?: string }, baseHref?: string) {
  const mediaSource = key === 'src' && ['audio', 'img', 'source', 'video'].includes(node?.tagName ?? '')
  if (mediaSource && /^(?:asset:|blob:|data:(?:audio|image|video)\/|https?:)/i.test(value)) return value
  // Tauri 页面使用自定义协议；受控同页片段需在 URL 解析前保留，脚注才能可靠跳转。
  if (key === 'href' && /^#[A-Za-z][\w:.-]*$/.test(value)) return value
  const transformed = defaultUrlTransform(value)
  if (!transformed) return ''
  try {
    const baseUrl = baseHref ?? (typeof window === 'undefined' ? 'http://localhost/' : window.location.href)
    const url = new URL(transformed, baseUrl)
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:' ? String(transformed) : ''
  } catch {
    return ''
  }
}
