import { useSyncExternalStore } from 'react'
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
const MAX_CUSTOM_ITEMS = 500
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

function normalizeItem(value: unknown): CustomExamKnowledge | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<CustomExamKnowledge>
  const title = text(candidate.title, 120)
  const summary = text(candidate.summary, 1_200)
  const steps = textList(candidate.steps, 20, 500)
  if (!title || !summary || !steps.length || !CATEGORY_IDS.has(candidate.categoryId ?? '')) return null
  const now = new Date().toISOString()
  const formats = Array.isArray(candidate.formats)
    ? candidate.formats.filter((format): format is ExamFormat => FORMATS.has(format)).slice(0, 7)
    : []
  const normalizedFormats: ExamFormat[] = formats.length ? [...new Set(formats)] : ['通用']
  return Object.freeze({
    aliases: textList(candidate.aliases, 12, 80),
    boundary: text(candidate.boundary, 1_200) || '这是用户扩展知识，请结合考试规则和可靠来源独立核验。',
    categoryId: candidate.categoryId ?? '',
    classic: false,
    createdAt: validDate(candidate.createdAt, now),
    evidenceIds: [],
    evidenceLevel: 'limited',
    formats: normalizedFormats,
    id: typeof candidate.id === 'string' && candidate.id.startsWith('custom-') ? candidate.id.slice(0, 100) : createId(),
    keywords: textList(candidate.keywords, 24, 60),
    origin: 'custom',
    rationale: text(candidate.rationale, 1_200) || '由用户添加，尚未完成内置论文证据审校。',
    sourceNote: text(candidate.sourceNote, 1_000),
    steps,
    summary,
    title,
    updatedAt: validDate(candidate.updatedAt, now),
  })
}

export function normalizeCustomExamKnowledge(value: unknown): readonly CustomExamKnowledge[] {
  const items = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as Partial<StoredExamKnowledge>).items)
      ? (value as Partial<StoredExamKnowledge>).items ?? []
      : []
  const normalized = items.map(normalizeItem).filter((item): item is CustomExamKnowledge => Boolean(item)).slice(0, MAX_CUSTOM_ITEMS)
  const unique = new Map(normalized.map((item) => [item.id, item]))
  return Object.freeze([...unique.values()].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)))
}

function createId() {
  const randomId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `custom-${randomId}`
}

function readInitialSnapshot() {
  if (typeof window === 'undefined') return Object.freeze([]) as readonly CustomExamKnowledge[]
  try {
    return normalizeCustomExamKnowledge(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return Object.freeze([]) as readonly CustomExamKnowledge[]
  }
}

let snapshot = readInitialSnapshot()

function writeSnapshot(items: readonly CustomExamKnowledge[]) {
  snapshot = Object.freeze([...items])
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ items: snapshot, version: 1 } satisfies StoredExamKnowledge))
    } catch {
      // 中文注释：存储不可用时仍保留当前会话内容，避免编辑结果立即丢失。
    }
  }
  listeners.forEach((listener) => listener())
}

function handleStorageChange(event: StorageEvent) {
  if (event.key !== STORAGE_KEY) return
  try {
    snapshot = normalizeCustomExamKnowledge(JSON.parse(event.newValue ?? 'null'))
    listeners.forEach((listener) => listener())
  } catch {
    // 其他标签页写入无效数据时保留当前有效快照。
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

export function useCustomExamKnowledge() {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
}

export function saveCustomExamKnowledge(draft: CustomExamKnowledgeDraft, existingId?: string) {
  const existing = existingId ? snapshot.find((item) => item.id === existingId) : undefined
  const now = new Date().toISOString()
  const item = normalizeItem({
    ...draft,
    createdAt: existing?.createdAt ?? now,
    id: existing?.id ?? createId(),
    updatedAt: now,
  })
  if (!item) throw new Error('请填写标题、摘要、知识分类和至少一条应用要点。')
  const next = [item, ...snapshot.filter((candidate) => candidate.id !== item.id)].slice(0, MAX_CUSTOM_ITEMS)
  writeSnapshot(next)
  return item
}

export function deleteCustomExamKnowledge(itemId: string) {
  if (!itemId.startsWith('custom-')) return
  writeSnapshot(snapshot.filter((item) => item.id !== itemId))
}

export function isCustomExamKnowledge(item: ExamStrategy): item is CustomExamKnowledge {
  return 'origin' in item && item.origin === 'custom'
}
