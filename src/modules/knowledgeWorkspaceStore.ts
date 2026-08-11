import { useSyncExternalStore } from 'react'
import {
  KNOWLEDGE_FOUNDATION_PATH,
  KNOWLEDGE_TOPIC_BY_ID,
  KNOWLEDGE_TOPICS,
  type KnowledgeTopicStatus,
} from './knowledgeCatalog'

export type KnowledgeWorkspaceSnapshot = {
  bookmarks: readonly string[]
  lastOpenedAt: string | null
  selectedTopicId: string
  statuses: Readonly<Record<string, KnowledgeTopicStatus>>
}

type StoredKnowledgeState = Pick<KnowledgeWorkspaceSnapshot, 'bookmarks' | 'lastOpenedAt' | 'selectedTopicId' | 'statuses'> & {
  version: 1
}

const STORAGE_KEY = 'random-token-studio:ai-knowledge:v1'
const listeners = new Set<() => void>()
const DEFAULT_TOPIC_ID = KNOWLEDGE_FOUNDATION_PATH[0] ?? KNOWLEDGE_TOPICS[0]?.id ?? ''

function validStoredDate(value: unknown) {
  if (typeof value !== 'string') return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

function emptySnapshot(): KnowledgeWorkspaceSnapshot {
  return { bookmarks: Object.freeze([]), lastOpenedAt: null, selectedTopicId: DEFAULT_TOPIC_ID, statuses: Object.freeze({}) }
}

function normalizeState(value: unknown): KnowledgeWorkspaceSnapshot {
  if (!value || typeof value !== 'object') return emptySnapshot()
  const candidate = value as Partial<StoredKnowledgeState>
  const statuses: Record<string, KnowledgeTopicStatus> = {}
  if (candidate.statuses && typeof candidate.statuses === 'object') {
    for (const [topicId, status] of Object.entries(candidate.statuses)) {
      if (KNOWLEDGE_TOPIC_BY_ID.has(topicId) && (status === 'not-started' || status === 'learning' || status === 'mastered')) {
        if (status !== 'not-started') statuses[topicId] = status
      }
    }
  }
  const bookmarks = Array.isArray(candidate.bookmarks)
    ? [...new Set(candidate.bookmarks.filter((id): id is string => typeof id === 'string' && KNOWLEDGE_TOPIC_BY_ID.has(id)))]
    : []
  const selectedTopicId = typeof candidate.selectedTopicId === 'string' && KNOWLEDGE_TOPIC_BY_ID.has(candidate.selectedTopicId)
    ? candidate.selectedTopicId
    : DEFAULT_TOPIC_ID
  return Object.freeze({
    bookmarks: Object.freeze(bookmarks),
    lastOpenedAt: validStoredDate(candidate.lastOpenedAt),
    selectedTopicId,
    statuses: Object.freeze(statuses),
  })
}

function readInitialSnapshot() {
  if (typeof window === 'undefined') return emptySnapshot()
  try {
    return normalizeState(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return emptySnapshot()
  }
}

let snapshot = readInitialSnapshot()

function writeSnapshot(next: KnowledgeWorkspaceSnapshot) {
  snapshot = Object.freeze(next)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...next, version: 1 } satisfies StoredKnowledgeState))
    } catch {
      // 中文注释：隐私模式或存储配额不足时仍保留当前会话状态，不让学习功能失效。
    }
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  if (!listeners.size && typeof window !== 'undefined') window.addEventListener('storage', handleStorageChange)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size && typeof window !== 'undefined') window.removeEventListener('storage', handleStorageChange)
  }
}

function handleStorageChange(event: StorageEvent) {
  if (event.key !== STORAGE_KEY) return
  try {
    const next = normalizeState(JSON.parse(event.newValue ?? 'null'))
    if (JSON.stringify(next) === JSON.stringify(snapshot)) return
    snapshot = next
    listeners.forEach((listener) => listener())
  } catch {
    // 其他标签页写入损坏内容时保持当前有效快照。
  }
}

export function useKnowledgeWorkspaceState() {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
}

export function selectKnowledgeTopic(topicId: string) {
  if (!KNOWLEDGE_TOPIC_BY_ID.has(topicId)) return
  const alreadyLearning = Boolean(snapshot.statuses[topicId])
  if (snapshot.selectedTopicId === topicId && alreadyLearning) return
  const statuses = snapshot.statuses[topicId]
    ? snapshot.statuses
    : Object.freeze({ ...snapshot.statuses, [topicId]: 'learning' as const })
  writeSnapshot({ ...snapshot, selectedTopicId: topicId, lastOpenedAt: new Date().toISOString(), statuses })
}

export function setKnowledgeTopicStatus(topicId: string, status: KnowledgeTopicStatus) {
  if (!KNOWLEDGE_TOPIC_BY_ID.has(topicId)) return
  const statuses = { ...snapshot.statuses }
  if (status === 'not-started') delete statuses[topicId]
  else statuses[topicId] = status
  writeSnapshot({ ...snapshot, statuses: Object.freeze(statuses) })
}

export function toggleKnowledgeBookmark(topicId: string) {
  if (!KNOWLEDGE_TOPIC_BY_ID.has(topicId)) return
  const current = new Set(snapshot.bookmarks)
  if (current.has(topicId)) current.delete(topicId)
  else current.add(topicId)
  writeSnapshot({ ...snapshot, bookmarks: Object.freeze([...current]) })
}

export function knowledgeProgress(state: KnowledgeWorkspaceSnapshot) {
  const learning = Object.values(state.statuses).filter((status) => status === 'learning').length
  const mastered = Object.values(state.statuses).filter((status) => status === 'mastered').length
  return {
    learning,
    mastered,
    percent: KNOWLEDGE_TOPICS.length ? mastered / KNOWLEDGE_TOPICS.length : 0,
    total: KNOWLEDGE_TOPICS.length,
  }
}

export function nextFoundationTopic(state: KnowledgeWorkspaceSnapshot) {
  return KNOWLEDGE_FOUNDATION_PATH
    .map((id) => KNOWLEDGE_TOPIC_BY_ID.get(id))
    .find((topic) => topic && state.statuses[topic.id] !== 'mastered') ?? KNOWLEDGE_TOPIC_BY_ID.get(DEFAULT_TOPIC_ID)
}
