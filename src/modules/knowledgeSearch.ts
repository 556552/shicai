import { PERSONAL_KNOWLEDGE_MAX_BYTES } from '../../shared/personalKnowledge.mjs'
import type { KnowledgeEntry } from './knowledgeWorkspaceStore'

type KnowledgeSearchText = { title: string; haystack: string }

function knowledgeSearchText(entry: KnowledgeEntry): KnowledgeSearchText {
  const detail = entry.kind === 'custom'
    ? `${entry.entry.body} ${entry.entry.sourceLabel}`
    : `${entry.topic.concepts.join(' ')} ${entry.topic.practice} ${entry.topic.pitfall}`
  return {
    title: entry.title.toLocaleLowerCase('zh-CN'),
    haystack: `${entry.category} ${entry.summary} ${entry.tags.join(' ')} ${detail}`.toLocaleLowerCase('zh-CN'),
  }
}

export function searchKnowledgeEntries(entries: readonly KnowledgeEntry[], query: string, readText = knowledgeSearchText) {
  const terms = query.trim().toLocaleLowerCase('zh-CN').split(/[\s,，/]+/).filter(Boolean)
  if (!terms.length) return entries
  return entries.map((entry) => {
    const { title, haystack } = readText(entry)
    const score = terms.reduce((total, term) => total + (title === term ? 16 : title.includes(term) ? 10 : haystack.includes(term) ? 3 : 0), 0)
    return { entry, score }
  }).filter((result) => result.score > 0)
    .sort((left, right) => right.score - left.score || left.entry.title.localeCompare(right.entry.title, 'zh-CN'))
    .map((result) => result.entry)
}

/** 当前不可变快照独占惰性索引；替换快照或卸载工作区即释放，不保留查询结果。 */
export function createKnowledgeSearch(entries: readonly KnowledgeEntry[], maxBytes = PERSONAL_KNOWLEDGE_MAX_BYTES) {
  const cache = new WeakMap<KnowledgeEntry, KnowledgeSearchText>()
  // 复用知识集合预算，按 UTF-16 的保守文本字节计费；超限仅跳过缓存，完整搜索仍执行。
  const budget = Number.isFinite(maxBytes) ? Math.max(0, Math.floor(maxBytes)) : PERSONAL_KNOWLEDGE_MAX_BYTES
  let retainedBytes = 0
  const readText = (entry: KnowledgeEntry) => {
    const cached = cache.get(entry)
    if (cached) return cached
    const value = knowledgeSearchText(entry)
    const bytes = 2 * (value.title.length + value.haystack.length)
    if (bytes <= budget - retainedBytes) { cache.set(entry, value); retainedBytes += bytes }
    return value
  }
  return (query: string, include?: (entry: KnowledgeEntry) => boolean) => searchKnowledgeEntries(include ? entries.filter(include) : entries, query, readText)
}