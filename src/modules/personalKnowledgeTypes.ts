export type PersonalKnowledgeKind = 'ai' | 'exam'
export type PersonalKnowledgeMode = 'local' | 'server'
export type PersonalKnowledgeResponse = {
  kind: PersonalKnowledgeKind
  revision: string
  entries: unknown[]
  updatedAt: string | null
}