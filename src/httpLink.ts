// 外部来源仅允许网页链接，保留本站相对路径和子目录部署。
export function httpLink(value?: string | null) {
  if (!value?.trim()) return ''
  try {
    const url = new URL(value, document.baseURI)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : ''
  } catch {
    return ''
  }
}