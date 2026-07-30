export type MaterialRelationType = {
  key: string
  forwardName: string
  reverseName: string
  symmetric: boolean
  color: string | null
  enabled: boolean
  sortOrder: number
}

export type MaterialGraphNode = {
  id: number
  groupId: number
  groupName: string
  itemType: string
  title: string | null
  valuePreview: string
}

export type MaterialRelation = {
  id: number
  revision: number
  sourceItemId: number
  targetItemId: number
  typeKey: string
  context: string
  createdAt: string
  updatedAt: string
  type: MaterialRelationType
  source: MaterialGraphNode
  target: MaterialGraphNode
}

export type MaterialGraph = {
  rootItemId: number
  engine: 'sql' | 'neo4j'
  configuredEngine: string
  fallbackReason: string | null
  nodes: MaterialGraphNode[]
  edges: MaterialRelation[]
}

export type MaterialRelationPath = {
  engine: 'sql' | 'neo4j'
  fallbackReason: string | null
  found: boolean
  itemIds: number[]
  nodes: MaterialGraphNode[]
  edges: MaterialRelation[]
}

export type GraphProjectionStatus = {
  configuredEngine: string
  enabled: boolean
  status: 'sql_only' | 'idle' | 'queued' | 'syncing' | 'ready' | 'error'
  pendingCount: number
  failedCount: number
  lastOutboxId: number | null
  lastSuccessAt: string | null
  lastRebuildAt: string | null
  lastError: string | null
  updatedAt: string | null
}

export type SaveMaterialRelationPayload = {
  id?: number | null
  sourceItemId: number
  targetItemId: number
  typeKey: string
  context?: string
  expectedRevision?: number
  requestId?: string
}
