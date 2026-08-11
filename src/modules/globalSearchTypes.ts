export type GlobalSearchKind = 'material' | 'quote' | 'history' | 'import' | 'tag'
export type GlobalSearchMode = 'auto' | 'lexical' | 'semantic' | 'hybrid'

export type SearchIndexStatus = {
  status: string
  documentVersion: string
  modelKey: string
  generation: number
  pendingCount: number
  lastSuccessAt: string | null
  lastError: string | null
  updatedAt: string | null
}

export type SearchIndexOverview = SearchIndexStatus & {
  enabled: boolean
  embedding: {
    provider: string
    model: string
    dimensions: number
    allowDownload: boolean
  }
  rerank: {
    provider: string
    model: string
  }
  indexHistory: boolean
  maximumExactVectors: number
  counts: {
    documents: number
    chunks: number
    embeddings: number
  }
}

export type SearchIndexRebuildResult = {
  started: boolean
  message: string
  index: SearchIndexOverview
}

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
    index: SearchIndexStatus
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
