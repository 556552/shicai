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
}
