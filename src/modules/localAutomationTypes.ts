/**
 * Local automation is intentionally expressed as a narrow, auditable recipe
 * contract. It is not a transport for arbitrary shell commands or browser
 * JavaScript. The server issues a plan and a paired local agent executes only
 * the declared capability on the selected device.
 */

export type LocalAutomationId = number | string

export const LOCAL_AUTOMATION_RECIPE_KINDS = [
  'apple_music_playlist',
  'apple_music_queue',
] as const

export type LocalAutomationRecipeKind = typeof LOCAL_AUTOMATION_RECIPE_KINDS[number]

export type LocalAutomationCapability =
  | 'apple_music_catalog'
  | 'apple_music_playlist'
  | 'apple_music_queue'
  | 'apple_music_system_player'
  | (string & {})

export type LocalAutomationDevicePlatform = 'macos' | 'browser_extension' | 'unknown' | (string & {})

export const LOCAL_AUTOMATION_DEVICE_STATUSES = [
  'active',
  'revoked',
  'unknown',
] as const

export type LocalAutomationDeviceStatus = typeof LOCAL_AUTOMATION_DEVICE_STATUSES[number] | (string & {})

export type LocalAutomationDevice = {
  id: string
  label: string
  platform: LocalAutomationDevicePlatform
  status: LocalAutomationDeviceStatus
  capabilities: LocalAutomationCapability[]
  agentVersion: string
  lastSeenAt: string | null
  pairedAt: string | null
  revokedAt: string | null
}

export type LocalAutomationRecipe = {
  id: number
  revision: number
  name: string
  recipeType: LocalAutomationRecipeKind
  definition: LocalAutomationRecipeDefinition
  enabled: boolean
  createdAt: string | null
  updatedAt: string | null
}

export type LocalAutomationRecipeDraft = {
  name: string
  recipeType: LocalAutomationRecipeKind
  definition: LocalAutomationRecipeDefinition
  enabled: boolean
}

export type LocalAutomationRecipeDefinition = {
  matchStrategy: 'best_match' | 'manual_review' | 'strict'
  maxTracks: number
  storefront: string
  /** The only supported target for the current macOS adapter. */
  targetMode: 'managed_playlist'
  managedPlaylistName?: string
  defaultPlaylistName?: string
  queueMode?: 'append' | 'replace'
  playlistMode?: 'append' | 'create_or_update'
  startPlayback: boolean
}

export type LocalAutomationPairingStatus = 'pending' | 'claimed' | 'expired' | 'cancelled'

export type LocalAutomationPairing = {
  id: string
  deviceLabel: string
  platform: LocalAutomationDevicePlatform
  capabilities: LocalAutomationCapability[]
  expiresAt: string | null
}

/** Plaintext code is returned only when a pairing is created and is never part of state reloads. */
export type LocalAutomationPairingResult = {
  pairing: LocalAutomationPairing
  pairingCode: string
}

export type LocalAutomationPairingDraft = {
  deviceLabel: string
  platform: Extract<LocalAutomationDevicePlatform, 'macos' | 'browser_extension' | 'unknown'>
  capabilities: LocalAutomationCapability[]
  expiresInMinutes: number
}

export type LocalAutomationPlaylistWriteMode = 'append' | 'create_or_update'

export type LocalAutomationAppleMusicTarget = {
  /** This is deliberately fixed: public Music automation cannot mutate Up Next. */
  targetMode: 'managed_playlist'
  playlistName: string
}

export type LocalAutomationPlanDraft = {
  recipeId: LocalAutomationId | null
  deviceId: LocalAutomationId | null
  songText: string
  target: LocalAutomationAppleMusicTarget
}

export const LOCAL_AUTOMATION_PLAN_STATUSES = [
  'draft',
  'awaiting_approval',
  'queued',
  'claimed',
  'running',
  'completed',
  'partial',
  'failed',
  'cancelled',
] as const

export type LocalAutomationPlanStatus = typeof LOCAL_AUTOMATION_PLAN_STATUSES[number]

export type LocalAutomationDryRunItemStatus = 'resolved' | 'ambiguous' | 'unresolved'

export type LocalAutomationTrackCandidate = {
  title?: string
  artist?: string
  album?: string
  durationMs?: number | null
  catalogId?: string | null
  confidence?: number
}

export type LocalAutomationDryRunItem = {
  sourceIndex: number
  artist: string
  title: string
  album: string
  isrc: string
  catalogId: string | null
  status: LocalAutomationDryRunItemStatus
  candidates: LocalAutomationTrackCandidate[]
  manualReviewConfirmed: boolean
  message: string
}

export type LocalAutomationDryRunSummary = {
  total: number
  resolved: number
  unresolved: number
  ambiguous: number
}

export type LocalAutomationPlanRecipeSnapshot = {
  id: number | null
  name: string
  recipeType: LocalAutomationRecipeKind
  definition: LocalAutomationRecipeDefinition
}

export type LocalAutomationPlanInput = {
  tracks: LocalAutomationTrackInput[]
  target: LocalAutomationAppleMusicTarget
}

/**
 * 创建计划命令的请求体。服务端按 shared/localAutomationCommandSchemas.mjs 校验：
 * recipeId 取正整数、deviceId 取不透明字符串，dryRun 与 expiresInMinutes 省略时由服务端取默认值。
 */
export type LocalAutomationPlanRequest = LocalAutomationPlanInput & {
  recipeId: LocalAutomationId
  deviceId: LocalAutomationId
  dryRun?: boolean
  expiresInMinutes?: number
}

export type LocalAutomationPlan = {
  id: number
  recipeId: number | null
  recipe: LocalAutomationPlanRecipeSnapshot
  deviceId: string
  status: LocalAutomationPlanStatus
  statusMessage: string
  dryRun: boolean
  input: LocalAutomationPlanInput
  preview: LocalAutomationDryRunItem[]
  previewSummary: LocalAutomationDryRunSummary
  action: string
  actionPayload: Record<string, unknown>
  expiresAt: string | null
  createdBy: string
  approvedBy: string
  approvedAt: string | null
  cancelledAt: string | null
  createdAt: string | null
  updatedAt: string | null
}

export type LocalAutomationRunStatus = Extract<
  LocalAutomationPlanStatus,
  'queued' | 'claimed' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled'
>

export type LocalAutomationRunItemResult = {
  sourceIndex: number
  status: 'succeeded' | 'skipped' | 'failed' | 'unresolved'
  catalogId?: string
  message: string
}

export type LocalAutomationRun = {
  id: number
  planId: number
  deviceId: string
  status: LocalAutomationRunStatus
  statusMessage: string
  action: string
  actionPayload: Record<string, unknown>
  createdAt: string | null
  updatedAt: string | null
  completedAt: string | null
  job?: {
    id: string
    status: LocalAutomationRunStatus
    statusMessage: string
    claimedAt: string | null
    leaseExpiresAt: string | null
    completedAt: string | null
    cancelRequestedAt: string | null
    itemResults: LocalAutomationRunItemResult[]
    resultSummary: Record<string, number>
  } | null
}

export type LocalAutomationState = {
  recipes: LocalAutomationRecipe[]
  devices: LocalAutomationDevice[]
  plans: LocalAutomationPlan[]
  runs: LocalAutomationRun[]
}

export type LocalAutomationTrackInput = {
  artist: string
  title: string
  album?: string
  catalogId?: string
  durationMs?: number
  isrc?: string
}

export function createLocalAutomationPlanDraft(
  recipeId: LocalAutomationId | null = null,
  deviceId: LocalAutomationId | null = null,
): LocalAutomationPlanDraft {
  return {
    recipeId,
    deviceId,
    songText: '',
    target: {
      targetMode: 'managed_playlist',
      playlistName: '',
    },
  }
}

export function isLocalAutomationPlanActive(status: LocalAutomationPlanStatus) {
  return status === 'queued' || status === 'claimed' || status === 'running'
}

export function isLocalAutomationRunActive(status: LocalAutomationRunStatus) {
  return status === 'queued' || status === 'claimed' || status === 'running'
}

export function localAutomationIdKey(id: LocalAutomationId | null | undefined) {
  return id === null || id === undefined ? '' : String(id)
}
