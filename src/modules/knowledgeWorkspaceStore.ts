import { useSyncExternalStore } from 'react'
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
  const value: CustomKnowledgeDraft = {
    body: trimmedText(draft.body, 80_000),
    category: trimmedText(draft.category, 60),
    sourceLabel: trimmedText(draft.sourceLabel, 120),
    sourceUrl: trimmedText(draft.sourceUrl, 2_000),
    summary: trimmedText(draft.summary, 500),
    tags: normalizedTags(draft.tags),
    title: trimmedText(draft.title, 160),
  }
  const errors: CustomKnowledgeDraftErrors = {}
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
    body: candidate.body ?? '',
    category: candidate.category ?? '',
    sourceLabel: candidate.sourceLabel ?? '',
    sourceUrl: candidate.sourceUrl ?? '',
    summary: candidate.summary ?? '',
    tags: candidate.tags ?? [],
    title: candidate.title ?? '',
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
  const selectedEntryId = window.localStorage.getItem(SELECTION_KEY)
  return selectedEntryId && hasKnowledgeEntry(state, selectedEntryId)
    ? Object.freeze({ ...state, selectedEntryId })
    : state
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

let snapshot = readInitialSnapshot()

function writeSnapshot(next: KnowledgeWorkspaceSnapshot) {
  const contentsChanged = next.customEntries !== snapshot.customEntries
  snapshot = Object.freeze(next)
  if (typeof window !== 'undefined') {
    try {
      // 打开条目只保存短 ID；正文仅在内容变化时写入，避免每次导航序列化整座知识库。
      if (contentsChanged) window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...next, version: 1 } satisfies StoredKnowledgeState))
      window.localStorage.setItem(SELECTION_KEY, next.selectedEntryId)
    } catch {
      // 中文注释：存储受限时仍保留当前会话中的有效知识，不中断编辑流程。
    }
  }
  listeners.forEach((listener) => listener())
}

function handleStorageChange(event: StorageEvent) {
  if (event.key !== null && event.key !== STORAGE_KEY && event.key !== SELECTION_KEY) return
  try {
    if (event.key === SELECTION_KEY) {
      const selectedEntryId = event.newValue ?? DEFAULT_ENTRY_ID
      if (snapshot.selectedEntryId === selectedEntryId || !hasKnowledgeEntry(snapshot, selectedEntryId)) return
      snapshot = Object.freeze({ ...snapshot, selectedEntryId })
      listeners.forEach((listener) => listener())
      return
    }
    const contents = normalizeKnowledgeWorkspaceState(JSON.parse(event.newValue ?? 'null'))
    // 旧标签页更新正文时可能附带过期选中 ID，独立偏好仍有效时优先保留；删除与清空不复活旧条目。
    const next = event.newValue === null ? contents : readSelectedEntry(contents)
    if (JSON.stringify(next) === JSON.stringify(snapshot)) return
    snapshot = next
    listeners.forEach((listener) => listener())
  } catch {
    // 其他标签页写入损坏内容时保留当前有效快照。
  }
}

function subscribe(listener: () => void) {
  if (!listeners.size && typeof window !== 'undefined') window.addEventListener('storage', handleStorageChange)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size && typeof window !== 'undefined') window.removeEventListener('storage', handleStorageChange)
  }
}

export function useKnowledgeWorkspaceState() {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
}

function createEntryId() {
  const token = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `custom:${token}`
}

export function addCustomKnowledgeEntry(draft: CustomKnowledgeDraft) {
  if (snapshot.customEntries.length >= MAX_CUSTOM_KNOWLEDGE_ENTRIES) return null
  const normalized = validateCustomKnowledgeDraft(draft)
  if (!normalized.valid) return null
  const timestamp = new Date().toISOString()
  const entry = Object.freeze({ ...normalized.value, createdAt: timestamp, id: createEntryId(), updatedAt: timestamp })
  writeSnapshot({ customEntries: Object.freeze([entry, ...snapshot.customEntries]), selectedEntryId: entry.id })
  return entry
}

export function updateCustomKnowledgeEntry(entryId: string, draft: CustomKnowledgeDraft) {
  const current = snapshot.customEntries.find((entry) => entry.id === entryId)
  if (!current) return null
  const normalized = validateCustomKnowledgeDraft(draft)
  if (!normalized.valid) return null
  const entry = Object.freeze({ ...current, ...normalized.value, updatedAt: new Date().toISOString() })
  writeSnapshot({
    ...snapshot,
    customEntries: Object.freeze(snapshot.customEntries.map((candidate) => candidate.id === entryId ? entry : candidate)),
  })
  return entry
}

export function deleteCustomKnowledgeEntry(entryId: string) {
  if (!snapshot.customEntries.some((entry) => entry.id === entryId)) return false
  writeSnapshot({
    customEntries: Object.freeze(snapshot.customEntries.filter((entry) => entry.id !== entryId)),
    selectedEntryId: snapshot.selectedEntryId === entryId ? DEFAULT_ENTRY_ID : snapshot.selectedEntryId,
  })
  return true
}

export function selectKnowledgeEntry(entryId: string) {
  if (!hasKnowledgeEntry(snapshot, entryId)) return
  if (snapshot.selectedEntryId === entryId) return
  writeSnapshot({ ...snapshot, selectedEntryId: entryId })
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
