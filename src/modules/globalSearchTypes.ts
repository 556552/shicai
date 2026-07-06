export type GlobalSearchKind = 'material' | 'quote' | 'history' | 'import' | 'tag'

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
}

export type SavedGlobalSearch = {
  id: string
  name: string
  query: string
  createdAt: string
}
