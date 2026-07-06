import type { TagStat } from './appSupport'

export type TagCenterSource = 'all' | 'material' | 'quote' | 'mixed'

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
