export type AnalyticsDailyGrowth = {
  date: string
  count: number
  total: number
}

export type AnalyticsImportSummary = {
  status: string | null
  sessions: number
  totalCount: number
  savedCount: number
  skippedCount: number
  failedCount: number
  attemptedCount: number
  successRate: number
}

export type AnalyticsRandomHit = {
  itemId: number
  groupId: number | null
  groupName: string
  itemType: string
  title: string
  valuePreview: string
  weight: number
  hitCount: number
  missRounds: number
  lastHitAt: string | null
}

export type AnalyticsTagUsage = {
  name: string
  color: string | null
  groupName: string | null
  materialCount: number
  quoteCount: number
  totalCount: number
}

export type AnalyticsMemoryTrend = {
  date: string
  total: number
  correct: number
  again: number
  accuracy: number
}

export type AnalyticsQuoteClick = {
  quoteId: number
  groupId: number | null
  groupName: string
  valuePreview: string
  clickCount: number
  lifetimeClickCount?: number
  lastClickedAt: string | null
}

export type AnalyticsHistoryTrend = {
  date: string
  count: number
  totalRequested: number
}

export type AnalyticsHistoryHour = {
  hour: number
  count: number
}

export type AnalyticsHistoryGroup = {
  groupId: number | null
  groupName: string
  count: number
  totalRequested: number
}

export type AnalyticsLibraryPerformance = {
  groupId: number
  name: string
  archived: boolean
  itemCount: number
  enabledCount: number
  mediaCount: number
  assetCount: number
  totalTextLength: number
  avgTextLength: number
  maxTextLength: number
  updatedAt: string | null
  performanceScore: number
}

export type ProductAnalyticsSettings = {
  anonymous: boolean
  enabled: boolean
  environmentLocked: boolean
  retentionDays: number
  storage: 'local'
  uploadEnabled: false
}

export type DatabaseMetricsSummary = {
  sampleCount: number
  acquireP95Ms: number | null
  queryCountP95: number | null
  queryP95Ms: number | null
  acquireErrorCount: number
  acquireTimeoutCount: number
  queryErrorCount: number
  queryTimeoutCount: number
}

export type DatabaseMetricsReport = DatabaseMetricsSummary & {
  byCommand: Array<DatabaseMetricsSummary & { command: string }>
  slowRequests: Array<{
    requestId: string
    command: string
    durationMs: number
    acquireMs: number
    queryCount: number
    queryMs: number
    outcome: 'ok' | 'error'
    time: string
  }>
}

export type ProductAnalyticsReport = {
  activeActors: number
  eventCount: number
  settings: ProductAnalyticsSettings
  onboarding: {
    completed: number
    completionRate: number
    launched: number
    medianMinutesToGenerate: number | null
  }
  importFunnel: {
    completed: number
    flows: number
    stages: Array<{
      abandoned: number
      dropOffRate: number
      reached: number
      step: string
    }>
  }
  advancedFeatures: Array<{
    actorCount: number
    eventCount: number
    key: string
    label: string
    unused: boolean
  }>
  sceneTemplates: {
    adopterCount: number
    adoptionRate: number
    applicationCount: number
    byScene: Array<{ count: number; sceneId: string }>
  }
  retention: Array<{
    cohortSize: number
    day: number
    rate: number
    retained: number
  }>
  postGeneration: {
    generations: number
    linkedGenerations: number
    actions: Array<{
      action: string
      actionCount: number
      conversionRate: number
      convertedGenerations: number
    }>
  }
  reliability: {
    database?: DatabaseMetricsReport
    requestCount: number
    clientErrorCount: number
    errorCount: number
    errorRate: number
    p50Ms: number | null
    p75Ms: number | null
    p95Ms: number | null
    durationBuckets: Array<{ bucket: string; count: number }>
    byCommand: Array<{
      command: string
      count: number
      errorCount: number
      errorRate: number
      p75Ms: number | null
    }>
  }
}

export type AnalyticsReport = {
  generatedAt: string
  rangeDays: number
  materialGrowth: AnalyticsDailyGrowth[]
  importSuccess: {
    totals: AnalyticsImportSummary
    byStatus: AnalyticsImportSummary[]
    trend: Array<AnalyticsImportSummary & { date: string }>
  }
  randomHits: AnalyticsRandomHit[]
  tagUsage: AnalyticsTagUsage[]
  memoryAccuracy: {
    trend: AnalyticsMemoryTrend[]
    overall: Omit<AnalyticsMemoryTrend, 'date'>
  }
  quoteClicks: AnalyticsQuoteClick[]
  historyFrequency: {
    trend: AnalyticsHistoryTrend[]
    byHour: AnalyticsHistoryHour[]
    byGroup: AnalyticsHistoryGroup[]
  }
  libraryPerformance: AnalyticsLibraryPerformance[]
  productAnalytics: ProductAnalyticsReport
}
