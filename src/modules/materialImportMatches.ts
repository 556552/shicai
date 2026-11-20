import { normalizeImportEntry, importIdentity, mergeTaggedText, type ImportPreviewRow, type ImportExistingEntry, type ImportIncomingEntry } from '../importPreview'
import type { useMaterialBackend } from './backendHooks'

/** 翻页时仅保留与文件匹配的文本及版本，避免把整个库的正文留在浏览器内存中。 */
export async function loadMaterialImportMatches(
  loadPage: ReturnType<typeof useMaterialBackend>['loadItemsForGroupsPage'],
  groupId: number,
  values: Array<string | ImportIncomingEntry>,
) {
  const pending = new Set<string>()
  for (const value of values) {
    const key = importIdentity(normalizeImportEntry(value).value)
    if (key) pending.add(key)
  }
  const matches: ImportExistingEntry[] = []
  const visited = new Set<string>()
  let cursor: string | null = null
  while (pending.size) {
    const page = await loadPage([groupId], true, cursor)
    for (const item of page.items) {
      if (item.groupId !== groupId || item.itemType !== 'text' || !pending.delete(importIdentity(item.value))) continue
      matches.push({ id: item.id, value: item.value, revision: item.revision, enabled: item.enabled, weight: item.weight })
    }
    cursor = page.nextCursor
    if (!cursor) break
    if (visited.has(cursor) || !page.items.length) throw new Error('素材导入预览分页未前进，请重试')
    visited.add(cursor)
  }
  return matches
}

/** 多行可能指向同一素材；按文件顺序合并成一次带预览版本的写入。 */
export function materialImportUpdates(rows: ImportPreviewRow[], merge: boolean) {
  const changes = new Map<number, { id: number; revision: number; original: ImportPreviewRow; value: string; enabled: boolean; weight: number }>()
  for (const row of rows) {
    if (!row.existingId || !row.existingRevision || row.existingValue === undefined
      || row.existingEnabled === undefined || row.existingWeight === undefined) throw new Error('素材预览已失效，请重新导入')
    const change = changes.get(row.existingId) ?? {
      id: row.existingId, revision: row.existingRevision, original: row,
      value: row.existingValue, enabled: row.existingEnabled, weight: row.existingWeight,
    }
    change.value = merge ? mergeTaggedText(change.value, row.value) : row.value
    change.enabled = row.enabled ?? change.enabled
    change.weight = row.weight ?? change.weight
    changes.set(change.id, change)
  }
  return [...changes.values()].filter(({ original, value, enabled, weight }) =>
    value.trim() !== original.existingValue?.trim() || enabled !== original.existingEnabled || weight !== original.existingWeight)
}