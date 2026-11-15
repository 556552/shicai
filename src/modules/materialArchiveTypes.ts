export type ArchivedMaterialGroup = {
  id: number
  name: string
  parentGroupId: number | null
  parentName: string | null
  parentArchived: boolean
  restoreAncestorId?: number | null
  restoreAncestorName?: string | null
  contentMode: 'direct' | 'modules' | 'mixed'
  archivedAt: string | null
}

export type ArchivedMaterialGroupsQuery = { search?: string; beforeId?: number | null; limit?: number }
export type ArchivedMaterialGroupsPage = { items: ArchivedMaterialGroup[]; hasMore: boolean; nextBeforeId: number | null }