/** 目录扫描和导入切分共用的标题守卫，避免一边收紧另一边仍把选项/读数当标题。 */

const SINGLE_LETTER_ROMAN_HEADINGS = new Set(['I', 'V', 'X'])
const WELL_FORMED_ROMAN_TOKEN = /^(?=[IVXLCDM]+$)M{0,4}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/i

/** A-H 是常见选项字母，不含 I，避免误伤罗马第一章。 */
export function isLatinChoiceOptionLine(line: string) {
  return /^(?:[A-H][.．、)]\s+|[（(][A-H][）)]\s*|[A-H][）)]\s+)\S/i.test(line)
}

export function isPlausibleRomanHeadingToken(token: string) {
  // 小写 i. / iv. 更常见于选项，真章节几乎都写 I. / IV.
  if (/[a-z]/.test(token) && token === token.toLowerCase()) return false
  const normalized = token.toUpperCase()
  if (!WELL_FORMED_ROMAN_TOKEN.test(normalized)) return false
  if (normalized.length === 1) return SINGLE_LETTER_ROMAN_HEADINGS.has(normalized)
  return true
}

/** 编号后面的正文更像选项、读数或算式，不像章节名。 */
export function isValueLikeHeadingBody(title: string) {
  const text = title.trim()
  if (!text) return true
  if (/^\d+(?:[.．,，]\d+)*$/.test(text)) return true
  if (/^\d+(?:[.．]\d+)?\s*[%％]/.test(text)) return true
  if (/[①②③④⑤⑥⑦⑧⑨⑩]/.test(text)) return true
  if (/^(?:正确|错误|不对|以上|以下|无法判断|都对|都不|圆周率|圆周|约等于)/.test(text)) return true
  if (/^(?:Both|All of|None of)\b/i.test(text)) return true
  if (/\b[A-D]\s+and\s+[A-D]\b/i.test(text)) return true
  if (/(?:大于|小于|高于|低于|不足|超过|约等于)/.test(text)) return true
  return text.length <= 48 && /[=≈≠≤≥<>＋+×÷/／]/.test(text)
}

export function isMeasureLikeHeadingTitle(title: string) {
  const text = title.trim()
  // “分”单独作单位；分级/分析这类标题不能被单位规则误伤。
  if (/^分(?:钟|\s|$|[0-9=≈<>％%])/.test(text)) return true
  if (/^(?:倍|%|％|元|秒|分钟|小时|天|米|厘米|毫米|万人|亿|种方法|种类型|种情形|左右)/.test(text)) return true
  if (/^(?:万|个)(?:\s|$|[0-9])/.test(text) || /^个$/.test(text)) return true
  if (/^(?:kg|g|mb|gb|kb)\b/i.test(text)) return true
  return isValueLikeHeadingBody(text)
}

export function isVersionOrDateLikeNumber(token: string) {
  const parts = token.split(/[.．]/)
  if ((parts[0] ?? '').length === 4) return true
  return parts.length >= 3 && Number(parts[0]) >= 13
}

export function isDecimalLikeOutlineNumber(token: string) {
  return token.split(/[.．]/).slice(1).some((part) => part.length > 1 && part.startsWith('0'))
}

export function shouldRejectHierarchicalHeading(token: string, title: string) {
  const text = title.trim()
  if (isMeasureLikeHeadingTitle(text)) return true
  if (isDecimalLikeOutlineNumber(token) || isVersionOrDateLikeNumber(token)) return true
  return token.split(/[.．]/).length >= 3 && /^(?:发布|版本|记录|更新|changelog)/i.test(text)
}

export function isLoneLiangSectionLine(line: string) {
  return /^两[、.．]/.test(line)
}

export type MarkdownFence = { marker: string; length: number }

/** 围栏只由同类且足够长的空尾标记关闭，避免示例中的短围栏泄露标题。 */
export function nextMarkdownFence(line: string, current: MarkdownFence | null): MarkdownFence | null {
  const match = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(line)
  if (!match) return current
  const marker = match[1][0]
  const suffix = match[2]
  if (current) return current.marker === marker && match[1].length >= current.length && !suffix.trim() ? null : current
  return marker === '`' && suffix.includes('`') ? null : { marker, length: match[1].length }
}
