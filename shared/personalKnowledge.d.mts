export type PersonalKnowledgeKind = 'ai' | 'exam'
export const PERSONAL_KNOWLEDGE_MAX_BYTES: number
export const PERSONAL_KNOWLEDGE_KINDS: readonly PersonalKnowledgeKind[]
export const PERSONAL_KNOWLEDGE_EXAM_CATEGORY_IDS: readonly string[]
export function validatePersonalKnowledgeKind(value: unknown): PersonalKnowledgeKind
export function validatePersonalKnowledgeEntryFields(kind: unknown, entries: unknown): Array<Record<string, unknown>>
export function validatePersonalKnowledgeEntries(kind: unknown, entries: unknown): Array<Record<string, unknown>>