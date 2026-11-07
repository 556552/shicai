import type { RecycleEntry } from './appSupport'

export type RecycleTargetFilter = 'all' | 'material_group' | 'material_item' | 'quote_group' | 'quote_item' | 'history' | 'background_asset'

export type RecycleBinQuery = {
  limit?: number
  targetType?: RecycleTargetFilter
  searchTerm?: string
  cursor?: string | null
}

export type RecycleBinPage = {
  items: RecycleEntry[]
  hasMore: boolean
  nextCursor: string | null
}