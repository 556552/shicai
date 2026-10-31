import { materialNodeFromRow } from './relation-helpers.mjs'

const words = new Intl.Segmenter('zh', { granularity: 'word' })
const STOP_WORDS = new Set(('the and for with from this that these those into about have has had are was were ' +
  'will would should could can not you your our their they its use using used also such than then when where ' +
  '一个 一种 一些 这个 那个 这些 那些 我们 你们 他们 它们 可以 需要 进行 使用 通过 以及 因为 所以 ' +
  '如果 但是 就是 具有 其中 相关 内容 资料 素材 说明 方法 介绍 示例 第一 第二').split(' '))
const MAX_TERMS = 24
const TAG_TEXT_LIMIT = 8192

function integerSetting(env, name, fallback, minimum, maximum) {
  const raw = `${env[name] ?? ''}`.trim()
  const value = raw ? Number(raw) : NaN
  return Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, Math.floor(value))) : fallback
}

export function relationSuggestionConfig(env = process.env) {
  return {
    candidateLimit: integerSetting(env, 'RELATION_SUGGESTION_CANDIDATE_LIMIT', 240, 40, 1000),
    textLimit: integerSetting(env, 'RELATION_SUGGESTION_TEXT_LIMIT', 6000, 500, 20000),
    tagTextLimit: TAG_TEXT_LIMIT,
  }
}

function normalized(value) {
  return `${value ?? ''}`.normalize('NFKC').toLowerCase().trim()
}

function contentText(value) {
  // 链接和二进制 data URL 不代表知识主题，避免附件路径生成伪关联。
  return normalized(value).replace(/(?:https?:\/\/|data:)[^\s<>]+/g, ' ').replace(/<[^>]*>/g, ' ')
}

function tokens(value) {
  const result = []
  for (const part of words.segment(contentText(value))) {
    const term = part.segment
    if (part.isWordLike && term.length >= 2 && term.length <= 40 && !STOP_WORDS.has(term) && !/^\d+$/.test(term)) result.push(term)
  }
  return result
}

function rowBody(row) {
  return row.node_item_type === 'text' ? row.node_value : ''
}

export function suggestionTags(row) {
  try {
    const value = JSON.parse(`${row.tags_json ?? '[]'}`)
    return Array.isArray(value) ? [...new Set(value.filter((tag) => typeof tag === 'string').map(normalized).filter(Boolean))].slice(0, 64) : []
  } catch { return [] }
}

export function suggestionTerms(row) {
  const scores = new Map()
  for (const term of tokens(rowBody(row))) scores.set(term, Math.min(3, (scores.get(term) ?? 0) + 1))
  for (const term of tokens(row.node_title)) scores.set(term, (scores.get(term) ?? 0) + 6)
  for (const tag of suggestionTags(row)) {
    for (const term of tokens(tag)) scores.set(term, (scores.get(term) ?? 0) + 4)
  }
  return [...scores].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).slice(0, MAX_TERMS).map(([term]) => term)
}

export function rankRelationSuggestions(source, candidates, terms, limit) {
  const sourceTags = new Set(suggestionTags(source))
  // 只对来源分词；候选按少量关键词匹配，避免每次检查数百篇正文重复运行分词器。
  const matchers = terms.map((term) => ({ term, pattern: /\p{Script=Han}/u.test(term) ? null
    : new RegExp(`(?<![\\p{L}\\p{N}_])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'u') }))
  const matches = (text) => matchers.filter(({ term, pattern }) => pattern ? pattern.test(text) : text.includes(term)).map(({ term }) => term)
  return candidates.map((row) => {
    const titleMatches = matches(contentText(row.node_title))
    const titleTerms = new Set(titleMatches)
    const commonTags = suggestionTags(row).filter((tag) => sourceTags.has(tag))
    const bodyMatches = matches(contentText(rowBody(row))).filter((term) => !titleTerms.has(term))
    const reasons = []
    if (commonTags.length) reasons.push(`共同标签：${commonTags.slice(0, 4).join('、')}`)
    if (titleMatches.length) reasons.push(`标题包含共同关键词：${titleMatches.slice(0, 4).join('、')}`)
    if (bodyMatches.length) reasons.push(`正文包含共同关键词：${bodyMatches.slice(0, 4).join('、')}`)
    return {
      item: materialNodeFromRow(row, 'node'),
      score: Math.min(commonTags.length, 4) * 10 + titleMatches.length * 5 + bodyMatches.length * 2,
      reasons,
    }
  }).filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score || right.item.id - left.item.id)
    .slice(0, limit)
}