import { safeMarkdownUrl } from './markdownSecurity'

export const DISPLAY_LINKIFY_MAX_CHARS = 1024 * 1024
export const DISPLAY_LINKIFY_MAX_MATCHES = 200
const DISPLAY_LINKIFY_MAX_URL_CHARS = 2048

export type DisplayLinkKind = 'url' | 'www' | 'email' | 'angle'

export type DisplayLinkMatch = {
  start: number
  end: number
  href: string
  kind: DisplayLinkKind
  text: string
}

export type DisplayLinkSegment =
  | { type: 'text'; text: string }
  | { type: 'field'; text: string }
  | { type: 'link'; text: string; href: string; kind: DisplayLinkKind }

export type DisplayLinkifyOptions = {
  maxChars?: number
  maxMatches?: number
}

const STARTER_PATTERN = /https?:\/\/|www\.|mailto:|<https?:\/\/|@/gi
const URL_BODY_CHARS = new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~:/?#[]@!$&'()*+,;=%")
const TRAILING_PUNCTUATION = new Set([
  '.', ',', ';', ':', '!', '?', ')', ']', '}', '\'', '"',
  '，', '。', '；', '：', '！', '？', '、', '》', '】', '〉', '」', '』',
])
const EMAIL_LOCAL_PATTERN = /[A-Za-z0-9._%+-]/
const EMAIL_DOMAIN_PATTERN = /[A-Za-z0-9.-]/
const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/
const WWW_PATTERN = /^www\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:[/:?#].*)?$/i

export function displayLinkifyEnabled(value?: boolean | null) {
  return value !== false
}

export function findDisplayLinks(text: string, options?: DisplayLinkifyOptions): DisplayLinkMatch[] {
  if (!text) return []
  const maxChars = Math.max(0, Math.min(text.length, options?.maxChars ?? DISPLAY_LINKIFY_MAX_CHARS))
  const maxMatches = Math.max(0, options?.maxMatches ?? DISPLAY_LINKIFY_MAX_MATCHES)
  if (!maxChars || !maxMatches) return []
  const source = maxChars === text.length ? text : text.slice(0, maxChars)
  const matches: DisplayLinkMatch[] = []
  const starter = new RegExp(STARTER_PATTERN.source, STARTER_PATTERN.flags)
  let mathScanOffset = 0
  let insideMath = false
  const isInsideMathAt = (index: number) => {
    while (mathScanOffset < index) {
      if (source[mathScanOffset] === '$' && source[mathScanOffset - 1] !== '\\') insideMath = !insideMath
      mathScanOffset += 1
    }
    const previous = source[index - 1] ?? ''
    return previous === '$' || previous === '\\' || insideMath
  }
  let found = starter.exec(source)
  while (found && matches.length < maxMatches) {
    const candidate = takeCandidate(source, found.index, found[0], isInsideMathAt(found.index))
    if (candidate) {
      const href = resolveDisplayLinkHref(candidate)
      if (href) {
        matches.push({ ...candidate, href })
        starter.lastIndex = candidate.end
        found = starter.exec(source)
        continue
      }
    }
    starter.lastIndex = found.index + 1
    found = starter.exec(source)
  }
  return matches
}

export function splitDisplayLinkSegments(text: string, options?: DisplayLinkifyOptions): DisplayLinkSegment[] {
  // 先按记录分隔符拆开，避免邮箱域名吞掉后续字段。普通网址中的连续短横线保持原样。
  if (options || !text.includes('----') || !text.includes('@') || text.length > DISPLAY_LINKIFY_MAX_CHARS) {
    return splitLinks(text, options)
  }
  const result: DisplayLinkSegment[] = []
  let cursor = 0
  for (const token of text.matchAll(/\S+/g)) {
    if (!token[0].includes('----') || !token[0].includes('@')) continue
    const fields = token[0].split(/(-{4,})/)
    const email = findDisplayLinks(fields[0]).at(-1)
    if (email?.kind !== 'email' || email.end !== fields[0].length) continue
    result.push(...splitLinks(text.slice(cursor, token.index + fields[0].length)))
    for (let i = 1; i < fields.length; i += 2) {
      result.push({ type: 'text', text: fields[i] })
      const value = fields[i + 1]
      if (/^(?:https?:\/\/|www\.)/i.test(value)) result.push(...splitLinks(value))
      else if (value) result.push({ type: 'field', text: value })
    }
    cursor = token.index + token[0].length
    if (result.length > DISPLAY_LINKIFY_MAX_MATCHES) return splitLinks(text)
  }
  if (!cursor) return splitLinks(text)
  if (cursor < text.length) result.push(...splitLinks(text.slice(cursor)))
  return result
}

function splitLinks(text: string, options?: DisplayLinkifyOptions): DisplayLinkSegment[] {
  const matches = findDisplayLinks(text, options)
  if (!matches.length) return [{ type: 'text', text }]
  const segments: DisplayLinkSegment[] = []
  let cursor = 0
  matches.forEach((match) => {
    if (match.start > cursor) segments.push({ type: 'text', text: text.slice(cursor, match.start) })
    segments.push({ type: 'link', text: match.text, href: match.href, kind: match.kind })
    cursor = match.end
  })
  if (cursor < text.length) segments.push({ type: 'text', text: text.slice(cursor) })
  return segments
}

function takeCandidate(source: string, index: number, token: string, insideMath: boolean): Omit<DisplayLinkMatch, 'href'> | null {
  if (token === '@') return takeEmailAround(source, index)
  if (token[0] === '<') return takeAngleUrl(source, index, insideMath)
  if (token.toLowerCase() === 'www.') return takeWww(source, index)
  if (token.toLowerCase() === 'mailto:') return takeMailto(source, index)
  return takeHttpUrl(source, index, 'url', insideMath)
}

function takeHttpUrl(source: string, start: number, kind: DisplayLinkKind, insideMath: boolean): Omit<DisplayLinkMatch, 'href'> | null {
  if (insideMath) return null
  let end = consumeUrlBody(source, start)
  end = trimTrailingPunctuation(source, start, end)
  if (end <= start) return null
  const text = source.slice(start, end)
  return isAcceptableHttpText(text) ? { start, end, kind, text } : null
}

function takeAngleUrl(source: string, start: number, insideMath: boolean): Omit<DisplayLinkMatch, 'href'> | null {
  const inner = takeHttpUrl(source, start + 1, 'angle', insideMath)
  if (!inner) return null
  return source[inner.end] === '>' ? { ...inner, kind: 'angle' } : inner
}

function takeWww(source: string, start: number): Omit<DisplayLinkMatch, 'href'> | null {
  if (start > 0 && /[A-Za-z0-9]/i.test(source[start - 1] ?? '')) return null
  let end = consumeUrlBody(source, start)
  end = trimTrailingPunctuation(source, start, end)
  const text = source.slice(start, end)
  return WWW_PATTERN.test(text) ? { start, end, kind: 'www', text } : null
}

function takeMailto(source: string, start: number): Omit<DisplayLinkMatch, 'href'> | null {
  // 地址只能紧跟 mailto:；越过非法字符继续找 @ 会在长文中反复扫描后缀。
  let at = start + 'mailto:'.length
  while (at < source.length && EMAIL_LOCAL_PATTERN.test(source[at])) at += 1
  if (source[at] !== '@') return null
  const email = takeEmailAround(source, at)
  if (!email || email.start !== start + 'mailto:'.length) return null
  return {
    start,
    end: email.end,
    kind: 'email',
    text: source.slice(start, email.end),
  }
}

function takeEmailAround(source: string, atIndex: number): Omit<DisplayLinkMatch, 'href'> | null {
  if (source[atIndex] !== '@') return null
  let start = atIndex
  while (start > 0 && EMAIL_LOCAL_PATTERN.test(source[start - 1] ?? '')) start -= 1
  if (start === atIndex) return null
  let end = atIndex + 1
  while (end < source.length && EMAIL_DOMAIN_PATTERN.test(source[end] ?? '')) end += 1
  end = trimTrailingPunctuation(source, start, end)
  const text = source.slice(start, end)
  const domain = text.slice(text.lastIndexOf('.') + 1)
  if (!EMAIL_PATTERN.test(text) || !/^[A-Za-z]{2,}$/.test(domain)) return null
  return { start, end, kind: 'email', text }
}

function consumeUrlBody(source: string, start: number) {
  let end = start
  const limit = Math.min(source.length, start + DISPLAY_LINKIFY_MAX_URL_CHARS)
  while (end < limit && isUrlBodyChar(source[end] ?? '')) {
    if (end > start && isHttpSchemeAt(source, end)) break
    end += 1
  }
  return end
}

function isUrlBodyChar(char: string) {
  const code = char.charCodeAt(0)
  return code >= 33 && code <= 126 && URL_BODY_CHARS.has(char)
}

function isHttpSchemeAt(source: string, index: number) {
  const next = source.slice(index, index + 8)
  return next.length >= 7 && /^https?:\/\//i.test(next)
}

function trimTrailingPunctuation(source: string, start: number, end: number) {
  let nextEnd = end
  let extraParentheses: number | undefined
  let extraBrackets: number | undefined
  while (nextEnd > start) {
    const char = source[nextEnd - 1] ?? ''
    // 仅首次遇到对应闭括号时统计余额，之后每裁一个减一，保留原先遇到平衡括号即停止的规则。
    if (char === ')') {
      extraParentheses ??= countChar(source, start, nextEnd, ')') - countChar(source, start, nextEnd, '(')
      if (extraParentheses <= 0) break
      extraParentheses -= 1
    }
    if (char === ']') {
      extraBrackets ??= countChar(source, start, nextEnd, ']') - countChar(source, start, nextEnd, '[')
      if (extraBrackets <= 0) break
      extraBrackets -= 1
    }
    if (!TRAILING_PUNCTUATION.has(char)) break
    nextEnd -= 1
  }
  return nextEnd
}

function countChar(source: string, start: number, end: number, char: string) {
  let count = 0
  for (let index = start; index < end; index += 1) {
    if (source[index] === char) count += 1
  }
  return count
}

function isAcceptableHttpText(text: string) {
  try {
    const url = new URL(text)
    return (url.protocol === 'http:' || url.protocol === 'https:') && isAcceptableHost(url.hostname)
  } catch {
    return false
  }
}

function isAcceptableHost(hostname: string) {
  if (!hostname) return false
  if (hostname === 'localhost' || hostname.startsWith('[')) return true
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return true
  return hostname.includes('.')
}

function resolveDisplayLinkHref(match: Omit<DisplayLinkMatch, 'href'>) {
  if (match.kind === 'www') return safeMarkdownUrl(`http://${match.text}`)
  if (match.kind === 'email') {
    const address = match.text.replace(/^mailto:/i, '')
    return safeMarkdownUrl(`mailto:${address}`)
  }
  return safeMarkdownUrl(match.text)
}
