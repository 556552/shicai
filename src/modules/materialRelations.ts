export type MaterialRelationLearningRole = 'none' | 'path' | 'contradiction'

export type MaterialRelationType = {
  key: string
  forwardName: string
  reverseName: string
  symmetric: boolean
  color: string | null
  enabled: boolean
  sortOrder: number
  learningRole: MaterialRelationLearningRole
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

export type MaterialRelationSummary = {
  outgoingCount: number
  incomingCount: number
  total: number
}

export type MaterialRelationLearningPlan = {
  strategy: 'path' | 'contradiction'
  itemId: number
  items: MaterialGraphNode[]
  pairs: Array<{ typeKey: string; typeName: string; item: MaterialGraphNode }>
}

export type MaterialRelationSuggestion = {
  item: MaterialGraphNode
  score: number
  reasons: string[]
}

export type MaterialRelationSuggestions = {
  itemId: number
  suggestions: MaterialRelationSuggestion[]
  candidateCount: number
  limited: boolean
  sourceIsolated: boolean
  terms: string[]
}

export type MaterialRelationHealthQuery = {
  groupId?: number | null
  kind?: 'isolated' | 'missing_prerequisite'
  typeKey?: string | null
  direction?: 'outgoing' | 'incoming'
  afterId?: number
  limit?: number
}

export type MaterialRelationHealth = {
  items: MaterialGraphNode[]
  nextCursor: number | null
  kind: 'isolated' | 'missing_prerequisite'
  typeKey: string | null
  direction: 'outgoing' | 'incoming'
}
