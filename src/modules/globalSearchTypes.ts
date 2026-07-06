export type GlobalSearchKind = 'material' | 'quote' | 'history' | 'import' | 'tag'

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
  groups: GlobalSearchGroup[]
}
