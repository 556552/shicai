import type { TagStat } from './appSupport'

export type TagCenterSource = 'all' | 'material' | 'quote' | 'mixed' | 'unused'

export type TagCenterQuery = {
  limit?: number
  searchTerm?: string
  source?: TagCenterSource
}

export type TagCenterEntry = TagStat & {
  materialGroupCount: number
  quoteGroupCount: number
  totalCount: number
}

export type TagCenterResult = {
  tags: TagCenterEntry[]
  total: number
  summary: {
    materialCount: number
    quoteCount: number
  }
}

export type AutoTagSource = 'all' | 'material' | 'quote'
export type AutoTagMatchMode = 'contains' | 'starts_with' | 'ends_with' | 'equals' | 'tagless'

export type AutoTagRule = {
  id: number
  name: string
  sourceType: AutoTagSource
  matchMode: AutoTagMatchMode
  pattern: string
  targetTags: string[]
  enabled: boolean
  priority: number
  createdAt: string
  updatedAt: string
}

export type AutoTagRuleDraft = {
  id?: number | null
  name: string
  sourceType: AutoTagSource
  matchMode: AutoTagMatchMode
  pattern: string
  targetTags: string[]
  enabled: boolean
  priority: number
}
