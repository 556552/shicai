import {
  allowedValue,
  booleanValue,
  boundedInteger,
  emptyPayload,
  objectArray,
  objectOrEmpty,
  optionalString,
  plainObject,
  positiveInteger,
  requiredString,
  stringArray,
} from './commandSchemaUtils.mjs'

// 本机自动化是受限的声明式工作流，不能退化成任意脚本、进程或 URL 执行入口。
export const LOCAL_AUTOMATION_RECIPE_TYPES = new Set([
  'apple_music_queue',
  'apple_music_playlist',
])

export const LOCAL_AUTOMATION_ACTION_KINDS = new Set([
  'apple_music.playlist',
])

export const LOCAL_AUTOMATION_DEVICE_CAPABILITIES = new Set([
  'apple_music_catalog',
  'apple_music_queue',
  'apple_music_playlist',
  'apple_music_system_player',
])

export const LOCAL_AUTOMATION_PLAN_STATUSES = new Set([
  'draft',
  'awaiting_approval',
  'queued',
  'claimed',
  'running',
  'completed',
  'partial',
  'failed',
  'cancelled',
])

export const LOCAL_AUTOMATION_RUN_STATUSES = new Set([
  'queued',
  'claimed',
  'running',
  'completed',
  'partial',
  'failed',
  'cancelled',
])

export const LOCAL_AUTOMATION_JOB_STATUSES = new Set([
  'queued',
  'claimed',
  'running',
  'completed',
  'partial',
  'failed',
  'cancelled',
])

export const LOCAL_AUTOMATION_REPORT_STATUSES = new Set([
  'running',
  'completed',
  'partial',
  'failed',
  'cancelled',
])

export const LOCAL_AUTOMATION_ITEM_RESULT_STATUSES = new Set([
  'succeeded',
  'skipped',
  'failed',
  'unresolved',
])

const APPLE_MUSIC_QUEUE_MODES = new Set(['append', 'replace'])
const APPLE_MUSIC_PLAYLIST_MODES = new Set(['append', 'create_or_update'])
// 当前 Music.app 队列没有可依赖的公开写接口，正式协议只承诺受管播放列表。
const APPLE_MUSIC_TARGET_MODES = new Set(['managed_playlist'])
const PAIRING_PLATFORMS = new Set(['browser_extension', 'macos', 'unknown'])
const PREVIEW_STATUSES = new Set(['ambiguous', 'resolved', 'unresolved'])
// macOS Music AppleScript adapter executes one fixed playlist operation at a time.
// Keep the plan contract within that adapter's bounded, reportable batch size.
const MAX_TRACKS = 100
const SAFE_OPAQUE_ID = /^[A-Za-z0-9._:-]{8,80}$/
const SAFE_CATALOG_ID = /^[A-Za-z0-9._:-]{1,128}$/
const SAFE_SECRET = /^[A-Za-z0-9_-]{24,200}$/

function opaqueId(value, label) {
  const id = requiredString(value, label, 80)
  if (!SAFE_OPAQUE_ID.test(id)) throw new Error(`${label}格式不正确`)
  return id
}

function opaqueSecret(value, label) {
  const secret = requiredString(value, label, 200)
  if (!SAFE_SECRET.test(secret)) throw new Error(`${label}格式不正确`)
  return secret
}

function appleMusicCatalogId(value, label = 'Apple Music 曲目 ID') {
  const id = optionalString(value, label, 128)
  if (id && !SAFE_CATALOG_ID.test(id)) throw new Error(`${label}格式不正确`)
  return id
}

function isrc(value) {
  const code = optionalString(value, 'ISRC', 20)?.replaceAll('-', '').toUpperCase()
  if (code && !/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code)) throw new Error('ISRC 格式不正确')
  return code
}

function track(value) {
  const source = plainObject(value, '歌曲')
  const durationMs = source.durationMs === undefined || source.durationMs === null || source.durationMs === ''
    ? undefined
    : boundedInteger(source.durationMs, '歌曲时长', 1_000, 60 * 60 * 1_000)
  return {
    artist: requiredString(source.artist, '歌手', 160),
    title: requiredString(source.title, '歌曲名', 160),
    album: optionalString(source.album, '专辑名', 160),
    catalogId: appleMusicCatalogId(source.catalogId),
    durationMs,
    isrc: isrc(source.isrc),
  }
}

export function normalizeLocalAutomationTracks(value, label = '歌曲列表') {
  const entries = objectArray(value, label, MAX_TRACKS).map(track)
  if (!entries.length) throw new Error(`${label}不能为空`)
  return entries
}

function previewCandidate(value) {
  const source = plainObject(value, '搜索候选')
  const confidence = source.confidence === undefined ? undefined : Number(source.confidence)
  if (confidence !== undefined && (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)) {
    throw new Error('候选置信度必须在 0-1 之间')
  }
  return {
    artist: optionalString(source.artist, '候选歌手', 160),
    title: optionalString(source.title, '候选歌曲名', 160),
    album: optionalString(source.album, '候选专辑名', 160),
    catalogId: appleMusicCatalogId(source.catalogId, '候选 Apple Music 曲目 ID'),
    confidence,
    durationMs: source.durationMs === undefined || source.durationMs === null || source.durationMs === ''
      ? undefined
      : boundedInteger(source.durationMs, '候选歌曲时长', 1_000, 60 * 60 * 1_000),
  }
}

function preview(value, tracks) {
  const source = plainObject(value, '歌曲预览')
  const sourceIndex = boundedInteger(source.sourceIndex, '歌曲序号', 0, Math.max(0, tracks.length - 1), 0)
  const status = allowedValue(source.status, PREVIEW_STATUSES, '预览状态', 'unresolved')
  const catalogId = appleMusicCatalogId(source.catalogId)
  const candidates = objectArray(source.candidates, '搜索候选', 12).map(previewCandidate)
  const manualReviewConfirmed = booleanValue(source.manualReviewConfirmed, '手动复核确认', false)
  if (status === 'resolved' && !catalogId) throw new Error('已匹配歌曲必须包含 Apple Music 曲目 ID')
  if (status === 'ambiguous' && !candidates.length) throw new Error('待确认歌曲必须包含候选项')
  if (manualReviewConfirmed && !(catalogId || tracks[sourceIndex]?.catalogId)) {
    throw new Error('手动复核确认必须包含 Apple Music 曲目 ID')
  }
  return {
    sourceIndex,
    status,
    catalogId,
    candidates,
    manualReviewConfirmed,
    message: optionalString(source.message, '预览说明', 500) ?? '',
  }
}

export function normalizeLocalAutomationPreviews(value, tracks) {
  if (value === undefined || value === null) return []
  const entries = objectArray(value, '歌曲预览', tracks.length).map((entry) => preview(entry, tracks))
  const indexes = new Set()
  for (const entry of entries) {
    if (indexes.has(entry.sourceIndex)) throw new Error('歌曲预览不能重复')
    indexes.add(entry.sourceIndex)
  }
  return entries
}

export function normalizeLocalAutomationRecipeDefinition(recipeType, value = {}) {
  const source = objectOrEmpty(value, '自动化配方')
  const common = {
    matchStrategy: allowedValue(source.matchStrategy, new Set(['best_match', 'manual_review', 'strict']), '匹配策略', 'best_match'),
    maxTracks: boundedInteger(source.maxTracks, '单次最大歌曲数', 1, MAX_TRACKS, 100),
    storefront: optionalString(source.storefront, '音乐地区', 8)?.toUpperCase() ?? '',
  }
  if (common.storefront && !/^[A-Z]{2,3}$/.test(common.storefront)) throw new Error('音乐地区格式不正确')

  if (recipeType === 'apple_music_queue') {
    const queueMode = allowedValue(source.queueMode, APPLE_MUSIC_QUEUE_MODES, '队列模式', 'append')
    const startPlayback = booleanValue(source.startPlayback, '执行后播放', false)
    if (startPlayback && queueMode !== 'replace') throw new Error('立即播放需要替换受管播放列表')
    return {
      ...common,
      queueMode,
      // Music.app 没有稳定的公开“当前队列”写接口；受管播放列表是正式支持的默认目标。
      targetMode: allowedValue(source.targetMode, APPLE_MUSIC_TARGET_MODES, '队列目标', 'managed_playlist'),
      managedPlaylistName: optionalString(source.managedPlaylistName, '受管播放列表名称', 120) || '蓍蔡播放队列',
      startPlayback,
    }
  }
  if (recipeType === 'apple_music_playlist') {
    const playlistMode = allowedValue(source.playlistMode, APPLE_MUSIC_PLAYLIST_MODES, '播放列表模式', 'create_or_update')
    const startPlayback = booleanValue(source.startPlayback, '执行后播放', false)
    if (startPlayback && playlistMode !== 'create_or_update') throw new Error('立即播放需要创建或更新受管播放列表')
    return {
      ...common,
      targetMode: 'managed_playlist',
      playlistMode,
      defaultPlaylistName: optionalString(source.defaultPlaylistName, '默认播放列表名称', 120) ?? '',
      startPlayback,
    }
  }
  throw new Error('自动化配方类型不支持')
}

function recipePayload(source) {
  const recipeType = allowedValue(source.recipeType, LOCAL_AUTOMATION_RECIPE_TYPES, '自动化配方类型')
  return {
    name: requiredString(source.name, '配方名称', 120),
    recipeType,
    definition: normalizeLocalAutomationRecipeDefinition(recipeType, source.definition),
    enabled: booleanValue(source.enabled, '启用配方', true),
  }
}

function pairingCapabilities(value) {
  const capabilities = [...new Set(stringArray(value, '设备能力', 12))]
  if (!capabilities.length) throw new Error('设备能力不能为空')
  for (const capability of capabilities) {
    if (!LOCAL_AUTOMATION_DEVICE_CAPABILITIES.has(capability)) throw new Error('设备能力不支持')
  }
  return capabilities.sort()
}

function planTarget(value) {
  const source = objectOrEmpty(value, '执行目标')
  return {
    playlistName: optionalString(source.playlistName, '播放列表名称', 120) ?? '',
    targetMode: allowedValue(source.targetMode, APPLE_MUSIC_TARGET_MODES, '执行目标模式', 'managed_playlist'),
  }
}

function itemResult(value) {
  const source = plainObject(value, '逐曲执行结果')
  return {
    sourceIndex: boundedInteger(source.sourceIndex, '歌曲序号', 0, MAX_TRACKS - 1, 0),
    status: allowedValue(source.status, LOCAL_AUTOMATION_ITEM_RESULT_STATUSES, '逐曲执行状态'),
    catalogId: appleMusicCatalogId(source.catalogId),
    message: optionalString(source.message, '逐曲执行说明', 500) ?? '',
  }
}

export const LOCAL_AUTOMATION_COMMAND_PAYLOAD_SCHEMAS = {
  load_local_automation_state: emptyPayload,

  create_local_automation_recipe: (payload) => recipePayload(plainObject(payload)),

  update_local_automation_recipe: (payload) => {
    const source = plainObject(payload)
    return {
      id: positiveInteger(source.id, '配方 ID'),
      expectedRevision: source.expectedRevision === undefined
        ? undefined
        : boundedInteger(source.expectedRevision, '配方版本', 1, Number.MAX_SAFE_INTEGER),
      ...recipePayload(source),
    }
  },

  delete_local_automation_recipe: (payload) => ({ id: positiveInteger(plainObject(payload).id, '配方 ID') }),

  create_local_automation_pairing: (payload) => {
    const source = plainObject(payload)
    return {
      deviceLabel: requiredString(source.deviceLabel, '设备名称', 120),
      capabilities: pairingCapabilities(source.capabilities),
      expiresInMinutes: boundedInteger(source.expiresInMinutes, '配对码有效期', 1, 30, 10),
      platform: allowedValue(source.platform, PAIRING_PLATFORMS, '设备平台', 'unknown'),
    }
  },

  claim_local_automation_pairing: (payload) => {
    const source = plainObject(payload)
    return {
      pairingCode: requiredString(source.pairingCode, '配对码', 80).replaceAll('-', '').toUpperCase(),
      pairingId: opaqueId(source.pairingId, '配对编号'),
      agentVersion: optionalString(source.agentVersion, '设备代理版本', 80) ?? '',
    }
  },

  revoke_local_automation_device: (payload) => ({
    deviceId: opaqueId(plainObject(payload).deviceId, '设备编号'),
  }),

  agent_heartbeat_local_automation_device: (payload) => {
    const source = plainObject(payload)
    return {
      deviceId: opaqueId(source.deviceId, '设备编号'),
      agentToken: opaqueSecret(source.agentToken, '设备令牌'),
      agentVersion: optionalString(source.agentVersion, '设备代理版本', 80) ?? '',
    }
  },

  create_local_automation_plan: (payload) => {
    const source = plainObject(payload)
    const tracks = normalizeLocalAutomationTracks(source.tracks)
    return {
      recipeId: positiveInteger(source.recipeId, '配方 ID'),
      deviceId: opaqueId(source.deviceId, '设备编号'),
      tracks,
      previews: normalizeLocalAutomationPreviews(source.previews, tracks),
      target: planTarget(source.target),
      dryRun: booleanValue(source.dryRun, '仅预览', true),
      expiresInMinutes: boundedInteger(source.expiresInMinutes, '计划有效期', 5, 7 * 24 * 60, 24 * 60),
    }
  },

  approve_local_automation_plan: (payload) => ({
    planId: positiveInteger(plainObject(payload).planId, '计划 ID'),
  }),

  cancel_local_automation_run: (payload) => {
    const source = plainObject(payload)
    return {
      runId: positiveInteger(source.runId, '执行 ID'),
      reason: optionalString(source.reason, '取消原因', 500) ?? '',
    }
  },

  agent_claim_local_automation_job: (payload) => {
    const source = plainObject(payload)
    return {
      deviceId: opaqueId(source.deviceId, '设备编号'),
      agentToken: opaqueSecret(source.agentToken, '设备令牌'),
    }
  },

  agent_report_local_automation_job: (payload) => {
    const source = plainObject(payload)
    const itemResults = objectArray(source.itemResults, '逐曲执行结果', MAX_TRACKS).map(itemResult)
    const itemIndexes = new Set()
    for (const result of itemResults) {
      if (itemIndexes.has(result.sourceIndex)) throw new Error('逐曲执行结果不能重复')
      itemIndexes.add(result.sourceIndex)
    }
    const status = allowedValue(source.status, LOCAL_AUTOMATION_REPORT_STATUSES, '任务状态')
    if (['completed', 'partial', 'failed'].includes(status) && !itemResults.length) {
      throw new Error('完成任务必须回传逐曲执行结果')
    }
    return {
      deviceId: opaqueId(source.deviceId, '设备编号'),
      agentToken: opaqueSecret(source.agentToken, '设备令牌'),
      jobId: opaqueId(source.jobId, '任务编号'),
      leaseToken: opaqueSecret(source.leaseToken, '任务租约'),
      status,
      itemResults,
      message: optionalString(source.message, '任务说明', 1_000) ?? '',
    }
  },
}
