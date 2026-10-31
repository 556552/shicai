import { useSyncExternalStore } from 'react'
import { createPersonalKnowledgeStorage } from './personalKnowledgePersistence'
import { assertLocalKnowledgeCollection, assertKnowledgeEntryUnchanged, localKnowledgeBackup, localKnowledgeBackupEntries } from './localKnowledgeStorage'
import {
  EXAM_CATEGORIES,
  type ExamFormat,
  type ExamStrategy,
} from './examKnowledge'

export type CustomExamKnowledge = ExamStrategy & {
  createdAt: string
  origin: 'custom'
  sourceNote: string
  updatedAt: string
}

export type CustomExamKnowledgeDraft = Pick<
  CustomExamKnowledge,
  'aliases' | 'boundary' | 'categoryId' | 'formats' | 'keywords' | 'rationale' | 'sourceNote' | 'steps' | 'summary' | 'title'
>

type StoredExamKnowledge = {
  items: readonly CustomExamKnowledge[]
  version: 1
}

const STORAGE_KEY = 'random-token-studio:exam-knowledge:v1'
export const MAX_CUSTOM_EXAM_ITEMS = 500
const EXAM_TEXT_LIMITS = { title: 120, summary: 1_200, boundary: 1_200, rationale: 1_200, sourceNote: 1_000 } as const
const EXAM_LIST_LIMITS = { steps: [20, 500], aliases: [12, 80], keywords: [24, 60] } as const
const CATEGORY_IDS = new Set(EXAM_CATEGORIES.map((category) => category.id))
const FORMATS = new Set<ExamFormat>(['通用', '选择题', '主观题', '数理题', '开卷', '口试/实操', '机考'])
const listeners = new Set<() => void>()

function text(value: unknown, maxLength: number) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

function textList(value: unknown, maxItems: number, maxLength: number) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map((item) => text(item, maxLength)).filter(Boolean))].slice(0, maxItems)
}

function validDate(value: unknown, fallback: string) {
  if (typeof value !== 'string') return fallback
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : fallback
}

function validateExamDraft(draft: CustomExamKnowledgeDraft) {
  for (const [key, limit] of Object.entries(EXAM_TEXT_LIMITS)) {
    const value = draft[key as keyof typeof EXAM_TEXT_LIMITS]
    if (typeof value === 'string' && value.trim().length > limit) throw new Error(`${key === 'title' ? '标题' : key === 'summary' ? '摘要' : key === 'sourceNote' ? '来源说明' : '说明内容'}最多可输入 ${limit} 个字符，请缩短后再保存。`)
  }
  for (const [key, [count, length]] of Object.entries(EXAM_LIST_LIMITS)) {
    const values = draft[key as keyof typeof EXAM_LIST_LIMITS]
    if (!Array.isArray(values) || values.length > count || values.some((value) => typeof value !== 'string' || value.trim().length > length)) {
      throw new Error(`${key === 'steps' ? '应用要点' : key === 'aliases' ? '别名' : '关键词'}最多 ${count} 条，每条最多 ${length} 个字符，请调整后再保存。`)
    }
  }
}

function normalizeItem(value: unknown): CustomExamKnowledge | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<CustomExamKnowledge>
  const title = text(candidate.title, EXAM_TEXT_LIMITS.title)
  const summary = text(candidate.summary, EXAM_TEXT_LIMITS.summary)
  const steps = textList(candidate.steps, ...EXAM_LIST_LIMITS.steps)
  if (!title || !summary || !steps.length || !CATEGORY_IDS.has(candidate.categoryId ?? '')) return null
  // 旧条目缺少时间戳时用固定值，读取不能重造修改时间并触发伪冲突。
  const fallbackDate = new Date(0).toISOString()
  const formats = Array.isArray(candidate.formats)
    ? candidate.formats.filter((format): format is ExamFormat => FORMATS.has(format)).slice(0, 7)
    : []
  const normalizedFormats: ExamFormat[] = formats.length ? [...new Set(formats)] : ['通用']
  return Object.freeze({
    aliases: textList(candidate.aliases, ...EXAM_LIST_LIMITS.aliases),
    boundary: text(candidate.boundary, EXAM_TEXT_LIMITS.boundary) || '这是用户扩展知识，请结合考试规则和可靠来源独立核验。',
    categoryId: candidate.categoryId ?? '',
    classic: false,
    createdAt: validDate(candidate.createdAt, fallbackDate),
    evidenceIds: [],
    evidenceLevel: 'limited',
    formats: normalizedFormats,
    id: typeof candidate.id === 'string' && candidate.id.startsWith('custom-') ? candidate.id.slice(0, 100) : createId(),
    keywords: textList(candidate.keywords, ...EXAM_LIST_LIMITS.keywords),
    origin: 'custom',
    rationale: text(candidate.rationale, EXAM_TEXT_LIMITS.rationale) || '由用户添加，尚未完成内置论文证据审校。',
    sourceNote: text(candidate.sourceNote, EXAM_TEXT_LIMITS.sourceNote),
    steps,
    summary,
    title,
    updatedAt: validDate(candidate.updatedAt, fallbackDate),
  })
}

export function normalizeCustomExamKnowledge(value: unknown): readonly CustomExamKnowledge[] {
  const items = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as Partial<StoredExamKnowledge>).items)
      ? (value as Partial<StoredExamKnowledge>).items ?? []
      : []
  const normalized = items.map(normalizeItem).filter((item): item is CustomExamKnowledge => Boolean(item)).slice(0, MAX_CUSTOM_EXAM_ITEMS)
  const unique = new Map(normalized.map((item) => [item.id, item]))
  return Object.freeze([...unique.values()].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)))
}

function createId() {
  const randomId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `custom-${randomId}`
}

function readPersistedKnowledge(value: unknown) {
  const next = normalizeCustomExamKnowledge(value)
  assertLocalKnowledgeCollection(value, 'items', next, true)
  return next
}

function readInitialSnapshot() {
  if (typeof window === 'undefined') return Object.freeze([]) as readonly CustomExamKnowledge[]
  try {
    return normalizeCustomExamKnowledge(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return Object.freeze([]) as readonly CustomExamKnowledge[]
  }
}

export const examKnowledgeStorage = createPersonalKnowledgeStorage<readonly CustomExamKnowledge[]>({
  kind: 'exam', key: STORAGE_KEY, read: readPersistedKnowledge,
  serialize: (items) => ({ items, version: 1 } satisfies StoredExamKnowledge),
  entries: (items) => items,
  fromEntries: (items) => ({ version: 1, items }),
  onRefresh: refreshSnapshot,
  onReset: () => { refreshSequence += 1; publishSnapshot([]) },
})

let snapshot = examKnowledgeStorage.getStatus().mode === 'server' ? Object.freeze([]) as readonly CustomExamKnowledge[] : readInitialSnapshot()
let refreshSequence = 0

function publishSnapshot(items: readonly CustomExamKnowledge[]) {
  snapshot = Object.freeze([...items])
  listeners.forEach((listener) => listener())
}

async function refreshSnapshot() {
  examKnowledgeStorage.observeContext()
  const sequence = ++refreshSequence
  const next = await examKnowledgeStorage.read()
  if (sequence === refreshSequence && (JSON.stringify(next) !== JSON.stringify(snapshot) || !examKnowledgeStorage.isCurrentSnapshot(snapshot))) publishSnapshot(next)
}

function handleStorageChange(event: StorageEvent) {
  if (event.key === null || event.key === STORAGE_KEY || event.key === `${STORAGE_KEY}:revision`) void refreshSnapshot().catch(() => undefined)
}

function refreshOnFocus() { void refreshSnapshot().catch(() => undefined) }

function subscribe(listener: () => void) {
  const first = !listeners.size
  listeners.add(listener)
  if (first && typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorageChange)
    window.addEventListener('focus', refreshOnFocus)
    void refreshSnapshot().catch(() => undefined)
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size && typeof window !== 'undefined') { window.removeEventListener('storage', handleStorageChange); window.removeEventListener('focus', refreshOnFocus) }
  }
}

async function mutateKnowledge(update: (current: readonly CustomExamKnowledge[]) => readonly CustomExamKnowledge[]) {
  const next = await examKnowledgeStorage.update(update)
  refreshSequence += 1
  publishSnapshot(next)
}

export function useCustomExamKnowledge() {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
}

export async function saveCustomExamKnowledge(draft: CustomExamKnowledgeDraft, existingId?: string, expected = snapshot.find((item) => item.id === existingId)) {
  validateExamDraft(draft)
  const now = new Date().toISOString()
  const item = normalizeItem({ ...draft, createdAt: expected?.createdAt ?? now, id: existingId ?? createId(), updatedAt: now })
  if (!item) throw new Error('请填写标题、摘要、知识分类和至少一条应用要点。')
  await mutateKnowledge((current) => {
    if (existingId) {
      const existing = current.find((entry) => entry.id === existingId)
      examKnowledgeStorage.assertEntryOrigin(expected)
      assertKnowledgeEntryUnchanged(existing, expected)
      if (!existing) throw new Error('这条知识已不存在，请重新打开知识库。')
    } else if (current.length >= MAX_CUSTOM_EXAM_ITEMS) {
      throw new Error(`最多可保存 ${MAX_CUSTOM_EXAM_ITEMS} 条个人扩展，请整理后再添加。`)
    }
    return [item, ...current.filter((candidate) => candidate.id !== item.id)]
  })
  return snapshot.find((value) => value.id === item.id)!
}

export async function deleteCustomExamKnowledge(itemId: string, expected = snapshot.find((item) => item.id === itemId)) {
  if (!itemId.startsWith('custom-')) return
  await mutateKnowledge((current) => {
    examKnowledgeStorage.assertEntryOrigin(expected)
    assertKnowledgeEntryUnchanged(current.find((item) => item.id === itemId), expected)
    return current.filter((item) => item.id !== itemId)
  })
}

export async function exportCustomExamKnowledge() {
  return localKnowledgeBackup('exam', await examKnowledgeStorage.read())
}

export async function importCustomExamKnowledge(value: unknown) {
  const source = localKnowledgeBackupEntries(value, 'exam')
  const entries = source.map((candidate) => {
    if (!candidate || typeof candidate !== 'object') throw new Error('知识文件包含无效条目，未导入任何内容。')
    validateExamDraft(candidate as CustomExamKnowledgeDraft)
    const entry = normalizeItem(candidate)
    if (!entry || typeof (candidate as CustomExamKnowledge).id !== 'string' || !(candidate as CustomExamKnowledge).id.startsWith('custom-')) throw new Error('知识文件包含无效条目，未导入任何内容。')
    return entry
  })
  assertLocalKnowledgeCollection({ items: source }, 'items', entries, false, '知识文件包含无效或被截断的条目，未导入任何内容。')
  let added = 0
  await mutateKnowledge((current) => {
    const byId = new Map(current.map((item) => [item.id, item]))
    for (const entry of entries) {
      const existing = byId.get(entry.id)
      if (existing) assertKnowledgeEntryUnchanged(existing, entry)
      else { byId.set(entry.id, entry); added += 1 }
    }
    if (byId.size > MAX_CUSTOM_EXAM_ITEMS) throw new Error(`导入后将超过 ${MAX_CUSTOM_EXAM_ITEMS} 条上限，未导入任何内容。`)
    return [...byId.values()]
  })
  return added
}

export function isCustomExamKnowledge(item: ExamStrategy): item is CustomExamKnowledge {
  return 'origin' in item && item.origin === 'custom'
}
