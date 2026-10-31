import { useSyncExternalStore } from 'react'
import { createPersonalKnowledgeStorage } from './personalKnowledgePersistence'
import { assertLocalKnowledgeCollection, assertKnowledgeEntryUnchanged, localKnowledgeBackup, localKnowledgeBackupEntries } from './localKnowledgeStorage'
import {
  AI_KNOWLEDGE_PACK,
  KNOWLEDGE_TOPICS,
  KNOWLEDGE_TOPIC_BY_ID,
  KNOWLEDGE_TRACK_BY_ID,
  type KnowledgeTopic,
} from './knowledgeCatalog'

export type CustomKnowledgeDraft = {
  body: string
  category: string
  sourceLabel: string
  sourceUrl: string
  summary: string
  tags: readonly string[]
  title: string
}

export type CustomKnowledgeEntry = CustomKnowledgeDraft & {
  createdAt: string
  id: string
  updatedAt: string
}

type KnowledgeEntryBase = {
  category: string
  id: string
  summary: string
  tags: readonly string[]
  title: string
  updatedAt: string
}

export type BuiltInKnowledgeEntry = KnowledgeEntryBase & {
  kind: 'built-in'
  topic: KnowledgeTopic
}

export type UserKnowledgeEntry = KnowledgeEntryBase & {
  entry: CustomKnowledgeEntry
  kind: 'custom'
}

export type KnowledgeEntry = BuiltInKnowledgeEntry | UserKnowledgeEntry

export type KnowledgeWorkspaceSnapshot = {
  customEntries: readonly CustomKnowledgeEntry[]
  selectedEntryId: string
}

export type CustomKnowledgeDraftErrors = Partial<Record<keyof CustomKnowledgeDraft, string>>

type StoredKnowledgeState = KnowledgeWorkspaceSnapshot & { version: 1 }

export const EMPTY_CUSTOM_KNOWLEDGE_DRAFT: CustomKnowledgeDraft = Object.freeze({
  body: '',
  category: '',
  sourceLabel: '',
  sourceUrl: '',
  summary: '',
  tags: Object.freeze([]),
  title: '',
})

const STORAGE_KEY = 'random-token-studio:ai-knowledge-entries:v1'
const SELECTION_KEY = `${STORAGE_KEY}:selection`
export const MAX_CUSTOM_KNOWLEDGE_ENTRIES = 2_000
const KNOWLEDGE_TEXT_LIMITS = { body: 80_000, category: 60, sourceLabel: 120, sourceUrl: 2_000, summary: 500, title: 160 } as const
const DEFAULT_ENTRY_ID = KNOWLEDGE_TOPICS[0]?.id ?? ''
const listeners = new Set<() => void>()

export const BUILT_IN_KNOWLEDGE_ENTRIES: readonly BuiltInKnowledgeEntry[] = Object.freeze(KNOWLEDGE_TOPICS.map((topic) => Object.freeze({
  category: KNOWLEDGE_TRACK_BY_ID.get(topic.trackId)?.title ?? '未分类',
  id: topic.id,
  kind: 'built-in' as const,
  summary: topic.summary,
  tags: topic.searchTerms,
  title: topic.title,
  topic,
  updatedAt: `${AI_KNOWLEDGE_PACK.updatedAt}T00:00:00.000Z`,
})))

function trimmedText(value: unknown, maxLength: number) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

function normalizedTags(value: unknown) {
  if (!Array.isArray(value)) return Object.freeze([]) as readonly string[]
  return Object.freeze([...new Set(value.map((tag) => trimmedText(tag, 32)).filter(Boolean))].slice(0, 16))
}

function normalizedDate(value: unknown, fallback: string) {
  if (typeof value !== 'string') return fallback
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : fallback
}

function validWebUrl(value: string) {
  if (!value) return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export function validateCustomKnowledgeDraft(draft: CustomKnowledgeDraft) {
  const errors: CustomKnowledgeDraftErrors = {}
  // 用户输入超限明确报错；保留原文供编辑，不能复用持久化数据的截断恢复逻辑。
  for (const [field, limit] of Object.entries(KNOWLEDGE_TEXT_LIMITS)) {
    const key = field as keyof typeof KNOWLEDGE_TEXT_LIMITS
    if (typeof draft[key] === 'string' && draft[key].trim().length > limit) errors[key] = `最多可输入 ${limit} 个字符，请缩短后再保存。`
  }
  if (!Array.isArray(draft.tags) || draft.tags.length > 16 || draft.tags.some((tag) => typeof tag !== 'string' || tag.trim().length > 32)) errors.tags = '最多可填写 16 个标签，每个标签最多 32 个字符。'
  const value: CustomKnowledgeDraft = {
    body: typeof draft.body === 'string' ? draft.body.trim() : '',
    category: typeof draft.category === 'string' ? draft.category.trim() : '',
    sourceLabel: typeof draft.sourceLabel === 'string' ? draft.sourceLabel.trim() : '',
    sourceUrl: typeof draft.sourceUrl === 'string' ? draft.sourceUrl.trim() : '',
    summary: typeof draft.summary === 'string' ? draft.summary.trim() : '',
    tags: normalizedTags(draft.tags),
    title: typeof draft.title === 'string' ? draft.title.trim() : '',
  }
  if (!value.title) errors.title = '请输入知识标题。'
  if (!value.category) errors.category = '请输入分类；新分类会自动创建。'
  if (!value.summary) errors.summary = '请输入一句话摘要。'
  if (!value.body) errors.body = '请输入知识正文。'
  if (!validWebUrl(value.sourceUrl)) errors.sourceUrl = '来源链接需要使用 http 或 https。'
  return { errors, valid: Object.keys(errors).length === 0, value }
}

function normalizeStoredEntry(value: unknown): CustomKnowledgeEntry | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<CustomKnowledgeEntry>
  const draft = validateCustomKnowledgeDraft({
    body: trimmedText(candidate.body, KNOWLEDGE_TEXT_LIMITS.body),
    category: trimmedText(candidate.category, KNOWLEDGE_TEXT_LIMITS.category),
    sourceLabel: trimmedText(candidate.sourceLabel, KNOWLEDGE_TEXT_LIMITS.sourceLabel),
    sourceUrl: trimmedText(candidate.sourceUrl, KNOWLEDGE_TEXT_LIMITS.sourceUrl),
    summary: trimmedText(candidate.summary, KNOWLEDGE_TEXT_LIMITS.summary),
    tags: normalizedTags(candidate.tags),
    title: trimmedText(candidate.title, KNOWLEDGE_TEXT_LIMITS.title),
  })
  const id = trimmedText(candidate.id, 120)
  if (!draft.valid || !id.startsWith('custom:')) return null
  const createdAt = normalizedDate(candidate.createdAt, new Date(0).toISOString())
  return Object.freeze({
    ...draft.value,
    createdAt,
    id,
    updatedAt: normalizedDate(candidate.updatedAt, createdAt),
  })
}

function emptySnapshot(): KnowledgeWorkspaceSnapshot {
  return Object.freeze({ customEntries: Object.freeze([]), selectedEntryId: DEFAULT_ENTRY_ID })
}

export function normalizeKnowledgeWorkspaceState(value: unknown): KnowledgeWorkspaceSnapshot {
  if (!value || typeof value !== 'object') return emptySnapshot()
  const candidate = value as Partial<StoredKnowledgeState>
  const customEntries: CustomKnowledgeEntry[] = []
  const customIds = new Set<string>()
  if (Array.isArray(candidate.customEntries)) {
    // 中文注释：逐条恢复并按 ID 去重，避免损坏或旧版本快照产生重复 React key 与歧义编辑目标。
    for (const storedEntry of candidate.customEntries) {
      const entry = normalizeStoredEntry(storedEntry)
      if (!entry || customIds.has(entry.id)) continue
      customEntries.push(entry)
      customIds.add(entry.id)
      if (customEntries.length >= MAX_CUSTOM_KNOWLEDGE_ENTRIES) break
    }
  }
  const selectedEntryId = typeof candidate.selectedEntryId === 'string'
    && (KNOWLEDGE_TOPIC_BY_ID.has(candidate.selectedEntryId) || customIds.has(candidate.selectedEntryId))
    ? candidate.selectedEntryId
    : DEFAULT_ENTRY_ID
  return Object.freeze({ customEntries: Object.freeze(customEntries), selectedEntryId })
}

function hasKnowledgeEntry(state: KnowledgeWorkspaceSnapshot, entryId: string) {
  return KNOWLEDGE_TOPIC_BY_ID.has(entryId) || state.customEntries.some((entry) => entry.id === entryId)
}

function readSelectedEntry(state: KnowledgeWorkspaceSnapshot): KnowledgeWorkspaceSnapshot {
  try {
    const selectedEntryId = window.localStorage.getItem(SELECTION_KEY)
    return selectedEntryId && hasKnowledgeEntry(state, selectedEntryId) ? Object.freeze({ ...state, selectedEntryId }) : state
  } catch { return state }
}

function readPersistedKnowledge(value: unknown) {
  const next = normalizeKnowledgeWorkspaceState(value)
  assertLocalKnowledgeCollection(value, 'customEntries', next.customEntries)
  return next
}

function readInitialSnapshot() {
  if (typeof window === 'undefined') return emptySnapshot()
  try {
    const state = normalizeKnowledgeWorkspaceState(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'))
    return readSelectedEntry(state)
  } catch {
    return emptySnapshot()
  }
}

export const aiKnowledgeStorage = createPersonalKnowledgeStorage<KnowledgeWorkspaceSnapshot>({
  kind: 'ai', key: STORAGE_KEY, read: readPersistedKnowledge,
  serialize: (value) => ({ ...value, version: 1 } satisfies StoredKnowledgeState),
  entries: (value) => value.customEntries,
  fromEntries: (customEntries) => ({ version: 1, customEntries }),
  onRefresh: refreshSnapshot,
  onReset: () => { refreshSequence += 1; publishSnapshot(emptySnapshot()) },
})

let snapshot = aiKnowledgeStorage.getStatus().mode === 'server' ? emptySnapshot() : readInitialSnapshot()
let refreshSequence = 0

function publishSnapshot(next: KnowledgeWorkspaceSnapshot) {
  snapshot = Object.freeze(next)
  listeners.forEach((listener) => listener())
}

function persistSelection(selectedEntryId: string) {
  try { window.localStorage.setItem(SELECTION_KEY, selectedEntryId) } catch { /* 选中项是可选偏好，正文已单独确认持久化。 */ }
}

async function refreshSnapshot() {
  aiKnowledgeStorage.observeContext()
  const sequence = ++refreshSequence
  const next = readSelectedEntry(await aiKnowledgeStorage.read())
  if (sequence === refreshSequence && (JSON.stringify(next) !== JSON.stringify(snapshot) || !aiKnowledgeStorage.isCurrentSnapshot(snapshot))) publishSnapshot(next)
}

function handleStorageChange(event: StorageEvent) {
  if (event.key === SELECTION_KEY) {
    // 选中项变化不重建正文数组，继续保留大知识库的 memo 边界。
    try {
      const selectedEntryId = window.localStorage.getItem(SELECTION_KEY) ?? DEFAULT_ENTRY_ID
      if (selectedEntryId !== snapshot.selectedEntryId && hasKnowledgeEntry(snapshot, selectedEntryId)) publishSnapshot({ ...snapshot, selectedEntryId })
    } catch { /* 可选偏好。 */ }
  } else if (event.key === null || event.key === STORAGE_KEY || event.key === `${STORAGE_KEY}:revision`) void refreshSnapshot().catch(() => undefined)
}

function refreshOnFocus() { void refreshSnapshot().catch(() => undefined) }

function subscribe(listener: () => void) {
  const first = !listeners.size
  listeners.add(listener)
  if (first && typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorageChange)
    window.addEventListener('focus', refreshOnFocus)
    // 页面卸载期间可能错过其他标签页事件，重新订阅时必须读取持久化版本。
    void refreshSnapshot().catch(() => undefined)
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size && typeof window !== 'undefined') { window.removeEventListener('storage', handleStorageChange); window.removeEventListener('focus', refreshOnFocus) }
  }
}

async function mutateKnowledge(update: (current: KnowledgeWorkspaceSnapshot) => KnowledgeWorkspaceSnapshot) {
  let selectedEntryId = snapshot.selectedEntryId
  const next = await aiKnowledgeStorage.update((current) => {
    const result = update(current)
    selectedEntryId = result.selectedEntryId
    return result
  })
  const selected = hasKnowledgeEntry(next, selectedEntryId) ? Object.freeze({ ...next, selectedEntryId }) : next
  refreshSequence += 1
  persistSelection(selected.selectedEntryId)
  publishSnapshot(selected)
  return selected
}

export function useKnowledgeWorkspaceState() {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
}

function createEntryId() {
  const token = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `custom:${token}`
}

export async function addCustomKnowledgeEntry(draft: CustomKnowledgeDraft) {
  const normalized = validateCustomKnowledgeDraft(draft)
  if (!normalized.valid) throw new Error(Object.values(normalized.errors).join(' '))
  const timestamp = new Date().toISOString()
  const entry = Object.freeze({ ...normalized.value, createdAt: timestamp, id: createEntryId(), updatedAt: timestamp })
  await mutateKnowledge((current) => {
    if (current.customEntries.length >= MAX_CUSTOM_KNOWLEDGE_ENTRIES) throw new Error(`最多可保存 ${MAX_CUSTOM_KNOWLEDGE_ENTRIES} 条自定义知识，请整理后再添加。`)
    return { customEntries: Object.freeze([entry, ...current.customEntries]), selectedEntryId: entry.id }
  })
  return snapshot.customEntries.find((value) => value.id === entry.id)!
}

export async function updateCustomKnowledgeEntry(entryId: string, draft: CustomKnowledgeDraft, expected = snapshot.customEntries.find((entry) => entry.id === entryId)) {
  const normalized = validateCustomKnowledgeDraft(draft)
  if (!normalized.valid) throw new Error(Object.values(normalized.errors).join(' '))
  let entry: CustomKnowledgeEntry | undefined
  await mutateKnowledge((current) => {
    const stored = current.customEntries.find((item) => item.id === entryId)
    aiKnowledgeStorage.assertEntryOrigin(expected)
    assertKnowledgeEntryUnchanged(stored, expected)
    if (!stored) throw new Error('这条知识已不存在，请重新打开知识库。')
    entry = Object.freeze({ ...stored, ...normalized.value, updatedAt: new Date().toISOString() })
    return { ...current, customEntries: Object.freeze(current.customEntries.map((item) => item.id === entryId ? entry! : item)) }
  })
  return snapshot.customEntries.find((value) => value.id === entry!.id)!
}

export async function deleteCustomKnowledgeEntry(entryId: string, expected = snapshot.customEntries.find((entry) => entry.id === entryId)) {
  await mutateKnowledge((current) => {
    aiKnowledgeStorage.assertEntryOrigin(expected)
    assertKnowledgeEntryUnchanged(current.customEntries.find((entry) => entry.id === entryId), expected)
    return { customEntries: Object.freeze(current.customEntries.filter((entry) => entry.id !== entryId)), selectedEntryId: current.selectedEntryId === entryId ? DEFAULT_ENTRY_ID : current.selectedEntryId }
  })
}

export function selectKnowledgeEntry(entryId: string) {
  if (!hasKnowledgeEntry(snapshot, entryId) || snapshot.selectedEntryId === entryId) return
  persistSelection(entryId)
  publishSnapshot({ ...snapshot, selectedEntryId: entryId })
}

export async function exportCustomKnowledge() {
  return localKnowledgeBackup('ai', (await aiKnowledgeStorage.read()).customEntries)
}

export async function importCustomKnowledge(value: unknown) {
  const source = localKnowledgeBackupEntries(value, 'ai')
  const entries = source.map((candidate) => {
    if (!candidate || typeof candidate !== 'object') throw new Error('知识文件包含无效条目，未导入任何内容。')
    const draft = candidate as CustomKnowledgeEntry
    const checked = validateCustomKnowledgeDraft({ ...draft, tags: Array.isArray(draft.tags) ? draft.tags : [] })
    const entry = normalizeStoredEntry(candidate)
    if (!checked.valid || !entry) throw new Error('知识文件包含无效或超长条目，未导入任何内容。')
    return entry
  })
  assertLocalKnowledgeCollection({ customEntries: source }, 'customEntries', entries, false, '知识文件包含无效或被截断的条目，未导入任何内容。')
  let added = 0
  await mutateKnowledge((current) => {
    const byId = new Map(current.customEntries.map((entry) => [entry.id, entry]))
    for (const entry of entries) {
      const existing = byId.get(entry.id)
      if (existing) assertKnowledgeEntryUnchanged(existing, entry)
      else { byId.set(entry.id, entry); added += 1 }
    }
    if (byId.size > MAX_CUSTOM_KNOWLEDGE_ENTRIES) throw new Error(`导入后将超过 ${MAX_CUSTOM_KNOWLEDGE_ENTRIES} 条上限，未导入任何内容。`)
    return { ...current, customEntries: Object.freeze([...byId.values()]) }
  })
  return added
}

export function knowledgeEntries(state: Pick<KnowledgeWorkspaceSnapshot, 'customEntries'>): readonly KnowledgeEntry[] {
  const custom: UserKnowledgeEntry[] = state.customEntries.map((entry) => ({
    category: entry.category,
    entry,
    id: entry.id,
    kind: 'custom',
    summary: entry.summary,
    tags: entry.tags,
    title: entry.title,
    updatedAt: entry.updatedAt,
  }))
  return [...custom, ...BUILT_IN_KNOWLEDGE_ENTRIES]
}

export function knowledgeEntryById(state: KnowledgeWorkspaceSnapshot, entryId: string) {
  const custom = state.customEntries.find((entry) => entry.id === entryId)
  if (custom) return knowledgeEntries({ customEntries: [custom] })[0]
  return BUILT_IN_KNOWLEDGE_ENTRIES.find((entry) => entry.id === entryId)
}

export function searchKnowledgeEntries(entries: readonly KnowledgeEntry[], query: string) {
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
