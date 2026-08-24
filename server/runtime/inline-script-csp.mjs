import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

/**
 * 生产 CSP 默认 script-src 'self'、没有 unsafe-inline。
 * index.html 里的首帧主题脚本必须带 sha256，否则会被浏览器静默拦掉，深色用户先闪一帧浅色。
 * 哈希从「正在服务的那份 HTML」派生，脚本改一个字节就自动跟随，不写死。
 */

const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi

export function extractInlineScriptSources(html) {
  const sources = []
  for (const match of html.matchAll(INLINE_SCRIPT)) {
    if (/\btype\s*=\s*['"](?:module|importmap)['"]/i.test(match[1] ?? '')) continue
    const source = match[2]
    if (source.trim()) sources.push(source)
  }
  return sources
}

export function sha256SourceToken(source) {
  return `'sha256-${createHash('sha256').update(source).digest('base64')}'`
}

export function extractInlineScriptHashes(html) {
  return extractInlineScriptSources(html).map(sha256SourceToken)
}

/** 空字符串视为未配置：docker-compose 的 `${CONTENT_SECURITY_POLICY:-}` 会注入空串，?? 回落不到默认值。 */
export function resolveConfiguredCsp(raw, fallback) {
  const trimmed = `${raw ?? ''}`.trim()
  return trimmed || fallback
}

export function applyInlineScriptHashes(csp, hashes) {
  if (!csp || !hashes.length) return csp
  if (!/\bscript-src\b/.test(csp)) return csp
  if (/\bscript-src\b[^;]*'unsafe-inline'/.test(csp)) return csp
  const missing = hashes.filter((hash) => !csp.includes(hash))
  if (!missing.length) return csp
  return csp.replace(/\bscript-src\b([^;]*)/, (_, rest) => `script-src${rest} ${missing.join(' ')}`)
}

export function loadInlineScriptHashesFromFiles(files) {
  for (const file of files) {
    if (!existsSync(file)) continue
    try {
      const hashes = extractInlineScriptHashes(readFileSync(file, 'utf8'))
      if (hashes.length) return hashes
    } catch {
      // 下一份候选仍可能读到正在服务的 HTML。
    }
  }
  return []
}

export function resolveContentSecurityPolicy(raw, fallback, htmlFiles) {
  return applyInlineScriptHashes(resolveConfiguredCsp(raw, fallback), loadInlineScriptHashesFromFiles(htmlFiles))
}
