import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import {
  LOCAL_AUTOMATION_ACTION_KINDS,
  LOCAL_AUTOMATION_RECIPE_TYPES,
  normalizeLocalAutomationRecipeDefinition,
} from '../../shared/localAutomationCommandSchemas.mjs'

export const LOCAL_AUTOMATION_PAIRING_CODE_BYTES = 18
export const LOCAL_AUTOMATION_AGENT_TOKEN_BYTES = 32
export const LOCAL_AUTOMATION_JOB_LEASE_BYTES = 32
export const LOCAL_AUTOMATION_JOB_LEASE_MS = 10 * 60 * 1_000
export const LOCAL_AUTOMATION_DEVICE_OFFLINE_MS = 2 * 60 * 1_000
export const LOCAL_AUTOMATION_MANAGED_PLAYLIST_PREFIX = '蓍蔡自动播放'

const LOCAL_AUTOMATION_MANAGED_PLAYLIST_SEPARATOR = ' - '
const LOCAL_AUTOMATION_MANAGED_PLAYLIST_NAME_MAX_LENGTH = 120

function opaqueToken(bytes) {
  return randomBytes(bytes).toString('base64url')
}

export function createLocalAutomationPairingCode() {
  // 使用十六进制避免随机字节本身出现分隔符；分组仅改善人工输入体验。
  return randomBytes(LOCAL_AUTOMATION_PAIRING_CODE_BYTES).toString('hex').toUpperCase().match(/.{1,4}/g).join('-')
}

export function normalizeLocalAutomationSecret(value) {
  return `${value ?? ''}`.replaceAll('-', '').trim().toUpperCase()
}

export function createLocalAutomationAgentToken() {
  return opaqueToken(LOCAL_AUTOMATION_AGENT_TOKEN_BYTES)
}

export function createLocalAutomationLeaseToken() {
  return opaqueToken(LOCAL_AUTOMATION_JOB_LEASE_BYTES)
}

export function localAutomationSecretHash(value) {
  return createHash('sha256').update(`${value ?? ''}`).digest('hex')
}

export function localAutomationSecretMatches(expectedHash, secret) {
  const expected = Buffer.from(`${expectedHash ?? ''}`, 'utf8')
  const actual = Buffer.from(localAutomationSecretHash(secret), 'utf8')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function parseLocalAutomationJson(value, fallback) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    return parsed === undefined || parsed === null ? fallback : parsed
  } catch {
    return fallback
  }
}

export function isoTime(value) {
  const milliseconds = Number(value)
  return Number.isFinite(milliseconds) && milliseconds > 0
    ? new Date(milliseconds).toISOString()
    : null
}

export function isLocalAutomationManagedPlaylistName(value) {
  const playlistName = `${value ?? ''}`.trim()
  return playlistName === LOCAL_AUTOMATION_MANAGED_PLAYLIST_PREFIX
    || playlistName.startsWith(`${LOCAL_AUTOMATION_MANAGED_PLAYLIST_PREFIX}${LOCAL_AUTOMATION_MANAGED_PLAYLIST_SEPARATOR}`)
    || playlistName.startsWith(`${LOCAL_AUTOMATION_MANAGED_PLAYLIST_PREFIX}-`)
}

// 用户填写的是受管播放列表的标签，而不是任意 Music.app 播放列表的写入授权。
// 统一前缀让 replace 永远不会命中常规个人播放列表。
export function normalizeLocalAutomationManagedPlaylistName(value) {
  const label = `${value ?? ''}`.trim()
  if (!label || isLocalAutomationManagedPlaylistName(label)) return label
  const maxLabelLength = Math.max(1, LOCAL_AUTOMATION_MANAGED_PLAYLIST_NAME_MAX_LENGTH
    - LOCAL_AUTOMATION_MANAGED_PLAYLIST_PREFIX.length - LOCAL_AUTOMATION_MANAGED_PLAYLIST_SEPARATOR.length)
  return `${LOCAL_AUTOMATION_MANAGED_PLAYLIST_PREFIX}${LOCAL_AUTOMATION_MANAGED_PLAYLIST_SEPARATOR}${label.slice(0, maxLabelLength)}`
}

export function localAutomationActionForRecipe(recipe, tracks, target = {}) {
  const recipeType = `${recipe?.recipeType ?? recipe?.recipe_type ?? ''}`
  if (!LOCAL_AUTOMATION_RECIPE_TYPES.has(recipeType)) throw new Error('自动化配方类型不支持')
  const definition = normalizeLocalAutomationRecipeDefinition(recipeType, recipe?.definition ?? recipe?.definition_json ?? {})
  if (tracks.length > definition.maxTracks) throw new Error(`歌曲数量超过配方允许的 ${definition.maxTracks} 首`)
  if (definition.matchStrategy === 'strict' && tracks.some((track) => !`${track?.artist ?? ''}`.trim() || !`${track?.album ?? ''}`.trim())) {
    throw new Error('严格匹配需要为每首歌曲填写歌手和专辑')
  }

  if (recipeType === 'apple_music_queue') {
    const targetMode = 'managed_playlist'
    const action = 'apple_music.playlist'
    if (!LOCAL_AUTOMATION_ACTION_KINDS.has(action)) throw new Error('自动化动作不支持')
    const playlistLabel = `${target?.playlistName ?? ''}`.trim() || definition.managedPlaylistName
    const playlistName = normalizeLocalAutomationManagedPlaylistName(playlistLabel)
    return {
      action,
      actionPayload: {
        schemaVersion: 1,
        recipeType,
        operation: action,
        matchStrategy: definition.matchStrategy,
        mode: definition.queueMode,
        queueMode: definition.queueMode,
        targetMode,
        playlistName,
        playlistLabel,
        startPlayback: definition.startPlayback,
        storefront: definition.storefront,
        tracks,
      },
    }
  }

  const playlistLabel = `${target?.playlistName ?? ''}`.trim() || definition.defaultPlaylistName
  if (!playlistLabel) throw new Error('播放列表配方需要目标播放列表名称')
  const playlistName = normalizeLocalAutomationManagedPlaylistName(playlistLabel)
  const action = 'apple_music.playlist'
  if (!LOCAL_AUTOMATION_ACTION_KINDS.has(action)) throw new Error('自动化动作不支持')
  return {
    action,
    actionPayload: {
      schemaVersion: 1,
      recipeType,
      operation: action,
      matchStrategy: definition.matchStrategy,
      targetMode: 'managed_playlist',
      playlistMode: definition.playlistMode,
      mode: definition.playlistMode === 'append' ? 'append' : 'replace',
      playlistName,
      playlistLabel,
      startPlayback: definition.startPlayback,
      storefront: definition.storefront,
      tracks,
    },
  }
}

export function localAutomationRequiredCapability(action) {
  if (action === 'apple_music.playlist') return 'apple_music_playlist'
  throw new Error('自动化动作不支持')
}

export function normalizeLocalAutomationPreview(tracks, providedPreviews = []) {
  const previewsByIndex = new Map(providedPreviews.map((entry) => [Number(entry.sourceIndex), entry]))
  return tracks.map((track, sourceIndex) => {
    const preview = previewsByIndex.get(sourceIndex)
    const catalogId = preview?.catalogId ?? track.catalogId ?? null
    // 浏览器或目录服务给出的结果只是候选信息，绝不能伪装成本机 Music 资料库已解析。
    // 只有 agent 的逐曲执行报告才会确认实际本机匹配结果。
    const status = preview?.status === 'ambiguous' ? 'ambiguous' : 'unresolved'
    const manualReviewConfirmed = preview?.manualReviewConfirmed === true
    return {
      sourceIndex,
      artist: track.artist,
      title: track.title,
      album: track.album ?? '',
      isrc: track.isrc ?? '',
      catalogId,
      status,
      candidates: Array.isArray(preview?.candidates) ? preview.candidates : [],
      manualReviewConfirmed,
      // Catalog IDs identify a catalog candidate, not a track that definitely exists in this device's Music library.
      message: manualReviewConfirmed
        ? '目录候选已由用户复核，仍需本机 Music 资料库确认'
        : (status === 'ambiguous'
            ? '存在多个目录候选，仍需本机 Music 资料库确认'
            : (catalogId
                ? '已提供 Apple Music 目录标识，仍需本机 Music 资料库确认'
                : '等待本机 Apple Music 适配器解析')),
    }
  })
}

export function localAutomationPreviewSummary(previews) {
  const summary = { total: previews.length, resolved: 0, unresolved: 0, ambiguous: 0 }
  for (const preview of previews) {
    if (preview.status === 'resolved') summary.resolved += 1
    else if (preview.status === 'ambiguous') summary.ambiguous += 1
    else summary.unresolved += 1
  }
  return summary
}

export function localAutomationResultSummary(itemResults = []) {
  const summary = { total: itemResults.length, succeeded: 0, skipped: 0, failed: 0, unresolved: 0 }
  for (const result of itemResults) {
    if (Object.hasOwn(summary, result.status)) summary[result.status] += 1
  }
  return summary
}
