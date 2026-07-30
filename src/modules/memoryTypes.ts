import type { ExtendedOutputFormat } from '../random'

export type MemoryPauseState = 'learning' | 'review' | 'relearning' | 'leech'
export type MemoryState = 'learning' | 'review' | 'relearning'
export type MemoryRating = 'again' | 'hard' | 'good' | 'easy'
export type MemoryAlgorithmMode = 'light' | 'standard' | 'intensive'

export type MemorySummary = {
  totalPlans: number
  totalReviews: number
  reviewedCount: number
  pendingCount: number
  dueCount: number
  overdueCount: number
  todayDueCount: number
  leechCount: number
  dailyLimit: number
  pausedCount: number
  currentStreak: number
  longestStreak: number
  recallRate: number
  forgetRate: number
  completionRate: number
  shouldNotify: boolean
  notificationDate: string
  notificationText: string
}

export type MemoryReview = {
  id: number
  planId: number
  historyId: number
  stage: number
  intervalMinutes: number
  intervalLabel: string
  dueAt: string
  status: 'pending' | 'reviewed' | 'skipped' | 'postponed'
  reviewedAt: string | null
  postponedUntil: string | null
  effectiveDueAt: string
  groupId: number | null
  groupName: string | null
  sourceLabel: string | null
  countRequested: number
  outputFormat: ExtendedOutputFormat
  includeIndex: boolean
  memoryState: MemoryState
  difficulty: number
  stabilityDays: number
  desiredRetention: number
  reviewCount: number
  lapseCount: number
  algorithmVersion: string
  note: string
  retrievability: number
  rating: MemoryRating | null
  resultPreview: string
  resultLength: number
  historyCreatedAt: string
}

export type MemoryDayCount = {
  date: string
  count: number
  rememberedCount?: number
  forgottenCount?: number
  recallRate?: number
  forgetRate?: number
}

export type MemoryProgressGroup = {
  groupId: number | null
  groupName: string
  totalPlans: number
  dueCount: number
  reviewedCount: number
  recallRate: number
}

export type MemoryProgressState = {
  state: MemoryState
  totalPlans: number
  dueCount: number
  reviewedCount: number
  recallRate: number
}

export type MemoryProgress = {
  groupStats: MemoryProgressGroup[]
  stateStats: MemoryProgressState[]
}

export type MemoryData = {
  summary: MemorySummary
  dueReviews: MemoryReview[]
  upcomingReviews: MemoryReview[]
  dayCounts: MemoryDayCount[]
  reviewDayCounts: MemoryDayCount[]
  progress: MemoryProgress
}

export type WebPushConfig = {
  available: boolean
  publicKey: string
}

export type WebPushSubscriptionPayload = {
  endpoint: string
  expirationTime?: number | null
  keys: {
    p256dh: string
    auth: string
  }
}
