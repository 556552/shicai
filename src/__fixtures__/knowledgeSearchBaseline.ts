import type { KnowledgeEntry } from '../modules/knowledgeWorkspaceStore'

export function referenceKnowledgeSearch(entries: readonly KnowledgeEntry[], query: string) {
  const terms = query.trim().toLocaleLowerCase('zh-CN').split(/[\s,，/]+/).filter(Boolean)
  if (!terms.length) return entries
  return entries.map((entry) => {
    const detail = entry.kind === 'custom'
      ? `${entry.entry.body} ${entry.entry.sourceLabel}`
      : `${entry.topic.concepts.join(' ')} ${entry.topic.practice} ${entry.topic.pitfall}`
    const title = entry.title.toLocaleLowerCase('zh-CN')
    const haystack = `${entry.category} ${entry.summary} ${entry.tags.join(' ')} ${detail}`.toLocaleLowerCase('zh-CN')
    const score = terms.reduce((total, term) => total + (title === term ? 16 : title.includes(term) ? 10 : haystack.includes(term) ? 3 : 0), 0)
    return { entry, score }
  }).filter((result) => result.score > 0)
    .sort((left, right) => right.score - left.score || left.entry.title.localeCompare(right.entry.title, 'zh-CN'))
    .map((result) => result.entry)
}