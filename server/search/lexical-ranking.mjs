const GLOBAL_SEARCH_PINYIN_BOUNDARIES = [
  ['a', '阿'],
  ['b', '八'],
  ['c', '嚓'],
  ['d', '咑'],
  ['e', '妸'],
  ['f', '发'],
  ['g', '旮'],
  ['h', '哈'],
  ['j', '讥'],
  ['k', '咔'],
  ['l', '垃'],
  ['m', '妈'],
  ['n', '拏'],
  ['o', '噢'],
  ['p', '妑'],
  ['q', '七'],
  ['r', '呥'],
  ['s', '仨'],
  ['t', '他'],
  ['w', '哇'],
  ['x', '夕'],
  ['y', '丫'],
  ['z', '帀'],
]
let globalSearchPinyinCollator = null
// 仅缓存 U+3400..U+9FFF 的单字，键空间天然有界，所有候选共享重复汉字结果。
const pinyinInitials = new Map()


export function rankSearchTexts(texts, terms, matched, limit) {
  return texts.map((text, index) => ({ index, score: Math.max(globalSearchScore(text, terms),
    matched[index] ? globalSearchScore(terms.join(' '), terms) : 0) }))
    .filter((item) => !terms.length || item.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, limit).map((item) => item.index)
}

export function globalSearchScore(value, terms) {
  if (!terms.length) return 1
  const source = `${value ?? ''}`
  const text = normalizeSearchText(source)
  const compactText = text.replace(/\s+/g, '')
  let initials
  // 仅拼音回退需要逐字比较；中文或全文直接命中不构造另一份正文。
  let score = 0
  for (const term of terms) {
    const needle = normalizeSearchText(term).replace(/\s+/g, '')
    if (!needle) continue
    if (text.includes(needle) || compactText.includes(needle)) {
      score += 12 + Math.min(8, needle.length)
      continue
    }
    if (/^[a-z0-9]+$/i.test(needle) && (initials ??= globalSearchPinyinInitials(source).replace(/\s+/g, '')).includes(needle)) {
      score += 9 + Math.min(6, needle.length)
      continue
    }
    if (needle.length >= 2 && fuzzySubsequence(compactText, needle)) {
      score += 3
      continue
    }
    return 0
  }
  return score
}

function normalizeSearchText(value) {
  return `${value ?? ''}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function globalSearchPinyinInitials(value) {
  return [...`${value ?? ''}`].map(globalSearchPinyinInitial).join('')
}

function globalSearchPinyinInitial(char) {
  if (/^[a-z0-9]$/i.test(char)) return char.toLowerCase()
  if (/\s/.test(char)) return ' '
  if (!/[\u3400-\u9fff]/u.test(char)) return ''
  if (pinyinInitials.has(char)) return pinyinInitials.get(char)
  if (!globalSearchPinyinCollator) globalSearchPinyinCollator = new Intl.Collator('zh-Hans-u-co-pinyin')
  let initial = 'z'
  for (const [letter, boundary] of GLOBAL_SEARCH_PINYIN_BOUNDARIES) {
    if (globalSearchPinyinCollator.compare(char, boundary) >= 0) {
      initial = letter
    } else {
      break
    }
  }
  pinyinInitials.set(char, initial)
  return initial
}

function fuzzySubsequence(text, needle) {
  let cursor = 0
  let gap = 0
  for (const char of needle) {
    const index = text.indexOf(char, cursor)
    if (index < 0) return false
    gap += index - cursor
    cursor = index + 1
  }
  return gap <= Math.max(2, needle.length * 2)
}