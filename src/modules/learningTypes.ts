export type LearningAction =
  | 'read'
  | 'recall'
  | 'answer'
  | 'explain'
  | 'compare'
  | 'solve'
  | 'create'
  | 'reflect'
  | 'feedback'
  | 'schedule'

export type LearningGoal = 'remember' | 'understand' | 'apply' | 'solve' | 'create'
export type LearningSourceType = 'manual' | 'material' | 'history' | 'reading' | 'memory'
export type LearningSessionStatus = 'active' | 'completed' | 'abandoned'
export type LearningErrorType =
  | ''
  | 'concept'
  | 'memory'
  | 'condition'
  | 'calculation'
  | 'comprehension'
  | 'expression'
  | 'uncertain'

export type LearningStep = {
  key: string
  action: LearningAction
  title: string
  prompt: string
  optional?: boolean
}

export type LearningMethodCategory = 'memory' | 'understanding' | 'practice' | 'reading' | 'output' | 'planning'

export type LearningMethod = {
  id: string
  version: number
  name: string
  category: LearningMethodCategory
  summary: string
  suitableFor: string
  defaultGoal: LearningGoal
  defaultMinutes: number
  evidence: 'core' | 'strong' | 'conditional' | 'supporting'
  steps: LearningStep[]
}

export type LearningStartSource = {
  sourceType: LearningSourceType
  sourceId: number | null
  sourceTitle: string
}

export type LearningSourceReference = {
  sourceType: LearningSourceType
  sourceId: number
  title: string
  content: string
  truncated: boolean
}

export type LearningSession = {
  id: number
  methodId: string
  methodVersion: number
  sourceType: LearningSourceType
  sourceId: number | null
  sourceTitle: string
  goal: LearningGoal
  durationMinutes: number
  status: LearningSessionStatus
  currentStep: number
  steps: LearningStep[]
  startedAt: string | null
  completedAt: string | null
  nextReviewAt: string | null
  reviewIntervalDays: number | null
  reviewedBySessionId: number | null
  createdAt: string | null
  updatedAt: string | null
}

export type LearningStats = {
  todayMinutes: number
  completedSessions: number
  attemptCount: number
  averageScore: number
  confidenceGap: number
  hintRate: number
  weakErrors: Array<{ errorType: LearningErrorType; count: number }>
}

export type LearnerSkillState = LearningStartSource & {
  attemptCount: number
  masteryScore: number | null
  confidenceGap: number
  hintRate: number
  dominantError: LearningErrorType
  lastPracticedAt: string | null
  recommendation: string
}

export type LearningOverview = {
  activeSession: LearningSession | null
  dueReviews: LearningSession[]
  upcomingReviewCount?: number
  recentSessions: LearningSession[]
  skillStates: LearnerSkillState[]
  stats: LearningStats
}

export type StartLearningSessionPayload = LearningStartSource & {
  reviewSessionId?: number | null
  methodId: string
  methodVersion: number
  goal: LearningGoal
  durationMinutes: number
  steps: LearningStep[]
}

export type AdvanceLearningSessionPayload = {
  sessionId: number
  stepKey: string
  actionType: LearningAction
  response: string
  score: number | null
  confidence: number
  usedHint: boolean
  errorType: LearningErrorType
  durationMs: number
  feedback: Record<string, unknown>
  nextStep: number
  completed: boolean
}
