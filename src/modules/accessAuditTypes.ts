export type AccessSessionEntry = {
  id: string
  current: boolean
  ip: string
  userAgent: string
  createdAt: string
  lastSeenAt: string
  expiresAt: string
}

export type AccessFailureEntry = {
  id: string
  createdAt: string
  ip: string
  userAgent: string
  reason: string
  count: number
  locked: boolean
  retryAfterSeconds: number
  expiresAt: string
}

export type AccessLockedSource = {
  key: string
  count: number
  locked: boolean
  retryAfterSeconds: number
  expiresAt: string
}

export type AccessAuditState = {
  generatedAt: string
  currentSessionId: string | null
  sessions: AccessSessionEntry[]
  failures: AccessFailureEntry[]
  lockedSources: AccessLockedSource[]
}

export type AccessSessionRevokeMode = 'others' | 'session'

export type AccessSessionMutationResult = {
  revokedCount: number
  message: string
}
