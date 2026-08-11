export type GlobalSearchKind = 'material' | 'quote' | 'history' | 'import' | 'tag'
export type GlobalSearchMode = 'auto' | 'lexical' | 'semantic' | 'hybrid'

export type GlobalSearchWeightFilter = {
  operator: '>' | '>=' | '<' | '<=' | '='
  value: number
}

export type GlobalSearchSyntax = {
  terms: string[]
  tags: string[]
  kinds: GlobalSearchKind[]
  typeFilter: string | null
  weight: GlobalSearchWeightFilter | null
}

export type GlobalSearchResult = {
  id: string
  kind: GlobalSearchKind
  title: string
  subtitle: string
  snippet: string
  sourceLabel: string
  targetId: number
  groupId: number | null
  createdAt: string | null
  updatedAt: string | null
  evidence?: {
    chunkId: number
    text: string
    heading: string | null
    startOffset: number
    endOffset: number
    vectorScore: number
  }
}

export type GlobalSearchGroup = {
  kind: GlobalSearchKind
  label: string
  count: number
  items: GlobalSearchResult[]
}

export type GlobalSearchResponse = {
  query: string
  total: number
  syntax: GlobalSearchSyntax
  groups: GlobalSearchGroup[]
  retrieval?: {
    requestedMode: 'auto' | 'lexical' | 'semantic' | 'hybrid'
    modeUsed: 'lexical' | 'semantic' | 'hybrid'
    degraded: boolean
    reasons: string[]
    reranked: boolean
    vectorIndexTruncated: boolean
    index: {
      status: string
      documentVersion: string
      modelKey: string
      generation: number
      pendingCount: number
      lastSuccessAt: string | null
      lastError: string | null
      updatedAt: string | null
    }
    timingMs: {
      lexical: number
      vector: number
      rerank: number
      total: number
    }
  }
}

export type SavedGlobalSearch = {
  id: string
  name: string
  query: string
  createdAt: string
}
