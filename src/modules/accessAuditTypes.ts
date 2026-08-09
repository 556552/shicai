export type AccessSessionEntry = {
  id: string
  current: boolean
  writable?: boolean
  ip: string
  userAgent: string
  createdIp?: string
  createdUserAgent?: string
  lastIp?: string
  lastUserAgent?: string
  scope?: string
  createdAt: string
  lastSeenAt: string
  expiresAt: string
  deviceId?: string
  deviceName?: string
  lastTransport?: string | null
  oldestPendingAt?: string | null
  pendingCount?: number
  retryCount?: number
  revokedAt?: string | null
  syncCount?: number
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
  access?: {
    required: boolean
    readOnly: boolean
    writable?: boolean
    source: string
    sessionTtlMs: number
    maxFailures: number
    failureWindowMs: number
  }
  sessions: AccessSessionEntry[]
  failures: AccessFailureEntry[]
  lockedSources: AccessLockedSource[]
}

export type AccessSessionRevokeMode = 'others' | 'session'

export type AccessSessionMutationResult = {
  revokedCount: number
  message: string
}

export type AccessModeMutationResult = {
  readOnly: boolean
  message: string
}
