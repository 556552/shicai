export type ReleaseChannel = 'stable' | 'beta'

export type ReleasePolicy = {
  automaticCheck: boolean
  checkIntervalMinutes: number
  channel: ReleaseChannel
  autoBackup: boolean
  autoRollback: boolean
  deferDays: number
  backupRetentionCount: number
  backupIncludeMedia: boolean
}

export type ReleaseInfo = {
  version: string
  channel: ReleaseChannel
  publishedAt: string | null
  notes: string[]
  notesUrl: string | null
  downloadUrl: string | null
  sizeBytes: number
  sha256: string | null
  minimumClientVersion: string | null
  maximumClientVersion: string | null
  minimumCloudVersion: string | null
  maximumCloudVersion: string | null
  minimumSchemaVersion: number
  targetSchemaVersion: number
  rollbackCompatible: boolean
}

export type ReleaseCenterState = {
  policy: ReleasePolicy
  currentVersion: string
  currentChannel: ReleaseChannel
  clientPlatform: string
  release: ReleaseInfo | null
  update: {
    detected: boolean
    available: boolean
    deferred: boolean
    deferredUntil: string | null
    message: string
  }
  compatibility: {
    status: 'compatible' | 'client_upgrade_required' | 'cloud_upgrade_required' | 'unknown'
    clientVersion: string
    cloudVersion: string
    message: string
  }
  check: {
    configured: boolean
    source: 'manifest' | 'environment' | 'none'
    manifestUrlConfigured: boolean
    checkedAt: string | null
    error: string | null
  }
}

export type ReleasePreflight = {
  ok: boolean
  checkedAt: string
  targetVersion: string | null
  checks: Array<{
    code: string
    status: 'pass' | 'warning' | 'blocked'
    label: string
    message: string
  }>
}

export type ReleasePreflightResult = {
  center: ReleaseCenterState
  preflight: ReleasePreflight
}

export type PreparedReleaseUpdate = ReleasePreflightResult & {
  backup: {
    message: string
    details: {
      fileName: string
      sizeBytes: number
      includesMedia: boolean
    }
  } | null
  preparedAt: string
  message: string
}
