import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { platform } from 'node:process'

export const APPLE_MUSIC_MANAGED_PLAYLIST_PREFIX = '蓍蔡自动播放'
export const MAX_APPLE_MUSIC_TRACKS_PER_JOB = 100

export class AppleMusicAutomationError extends Error {
  constructor(code, message, options = {}) {
    super(message, options)
    this.name = 'AppleMusicAutomationError'
    this.code = code
  }
}

function boundedText(value, field, maxLength, { required = false } = {}) {
  if (value == null) {
    if (required) throw new AppleMusicAutomationError('invalid_payload', `${field} 不能为空`)
    return ''
  }
  if (typeof value !== 'string') throw new AppleMusicAutomationError('invalid_payload', `${field} 必须是文本`)
  const normalized = Array.from(value, (character) => {
    const code = character.charCodeAt(0)
    return code <= 31 || code === 127 ? ' ' : character
  }).join('').trim()
  if (required && !normalized) throw new AppleMusicAutomationError('invalid_payload', `${field} 不能为空`)
  if (normalized.length > maxLength) throw new AppleMusicAutomationError('invalid_payload', `${field} 过长`)
  return normalized
}

function boundedIdentifier(value, field) {
  const normalized = boundedText(String(value ?? ''), field, 120, { required: true })
  if (!/^[A-Za-z0-9._:-]+$/.test(normalized)) {
    throw new AppleMusicAutomationError('invalid_payload', `${field} 格式无效`)
  }
  return normalized
}

/**
 * Normalize the narrow track shape accepted by the local Apple Music adapter.
 * Catalog IDs are retained for auditability. Music.app Apple Events resolve the
 * track against the signed-in local library using title, artist, and album.
 */
export function normalizeAppleMusicTracks(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AppleMusicAutomationError('invalid_payload', '至少需要一首歌曲')
  }
  if (value.length > MAX_APPLE_MUSIC_TRACKS_PER_JOB) {
    throw new AppleMusicAutomationError('invalid_payload', `单次最多处理 ${MAX_APPLE_MUSIC_TRACKS_PER_JOB} 首歌曲`)
  }
  return value.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new AppleMusicAutomationError('invalid_payload', `第 ${index + 1} 首歌曲格式无效`)
    }
    const source = entry
    const title = boundedText(source.title ?? source.name ?? '', `第 ${index + 1} 首歌曲标题`, 240, { required: true })
    const artist = boundedText(source.artist ?? source.artistName ?? '', `第 ${index + 1} 首歌曲艺人`, 240)
    const album = boundedText(source.album ?? source.albumTitle ?? '', `第 ${index + 1} 首歌曲专辑`, 240)
    const catalogId = boundedText(source.catalogId ?? source.id ?? '', `第 ${index + 1} 首歌曲目录 ID`, 160)
    return { title, artist, album, catalogId }
  })
}

export function managedPlaylistName(runIdentifier) {
  const runId = boundedIdentifier(runIdentifier, '运行 ID')
  const suffix = createHash('sha256').update(runId).digest('hex').slice(0, 16)
  return `${APPLE_MUSIC_MANAGED_PLAYLIST_PREFIX}-${suffix}`
}

function selectedPlaylistName(value, runId) {
  const name = boundedText(value ?? '', '播放列表名称', 120)
  const selected = name || managedPlaylistName(runId)
  if (
    selected !== APPLE_MUSIC_MANAGED_PLAYLIST_PREFIX
    && !selected.startsWith(`${APPLE_MUSIC_MANAGED_PLAYLIST_PREFIX} - `)
    && !selected.startsWith(`${APPLE_MUSIC_MANAGED_PLAYLIST_PREFIX}-`)
  ) {
    throw new AppleMusicAutomationError('unsafe_playlist', '播放列表必须位于蓍蔡受管播放列表命名空间')
  }
  return selected
}

export function normalizeAppleMusicAction(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppleMusicAutomationError('invalid_payload', 'Apple Music 动作格式无效')
  }
  const source = value
  const operation = boundedText(source.operation ?? source.action, '动作', 80, { required: true })
  if (operation !== 'apple_music.playlist') {
    throw new AppleMusicAutomationError('unsupported_action', `不支持的 Apple Music 动作：${operation}`)
  }
  const target = boundedText(source.target ?? source.targetMode ?? 'managed_playlist', '目标', 80, { required: true })
  if (target === 'current_queue' || target === 'up_next') {
    throw new AppleMusicAutomationError(
      'unsupported_target',
      'macOS Music 的公开自动化接口不支持修改当前播放队列；请使用受控播放列表目标。',
    )
  }
  if (target !== 'managed_playlist') {
    throw new AppleMusicAutomationError('unsupported_target', `不支持的 Apple Music 目标：${target}`)
  }
  const mode = boundedText(source.mode ?? source.queueMode ?? 'replace', '模式', 40, { required: true })
  if (!['append', 'replace'].includes(mode)) {
    throw new AppleMusicAutomationError('invalid_payload', '模式必须为 append 或 replace')
  }
  const startPlayback = source.startPlayback === true || source.play === true
  if (mode === 'append' && startPlayback) {
    throw new AppleMusicAutomationError(
      'invalid_payload',
      '追加到托管播放列表不会重排当前播放内容；如需立即播放，请使用 replace 模式。',
    )
  }
  const matchStrategy = boundedText(source.matchStrategy ?? 'best_match', '匹配策略', 40, { required: true })
  if (!['best_match', 'manual_review', 'strict'].includes(matchStrategy)) {
    throw new AppleMusicAutomationError('invalid_payload', '匹配策略不受支持')
  }
  const runId = boundedIdentifier(source.runId ?? source.jobId ?? source.planId, '运行 ID')
  const tracks = normalizeAppleMusicTracks(source.tracks)
  if (matchStrategy === 'strict' && tracks.some((track) => !track.artist || !track.album)) {
    throw new AppleMusicAutomationError('invalid_payload', '严格匹配需要为每首歌曲填写歌手和专辑')
  }
  return {
    matchStrategy,
    mode,
    playlistName: selectedPlaylistName(source.playlistName ?? source.target?.playlistName, runId),
    runId,
    startPlayback,
    tracks,
  }
}

/**
 * AppleScript is fixed and receives every user-derived value as an argv item.
 * This keeps text titles and artists out of executable script source.
 */
export function managedPlaylistAppleScript() {
  return String.raw`
on run argv
  if (count of argv) < 3 then error "invalid arguments"
  set playlistName to item 1 of argv
  set executionMode to item 2 of argv
  set shouldStartPlayback to item 3 of argv
  set resultLines to {}

  tell application "Music"
    launch
    set argvCount to count of argv
    if executionMode is "replace" then
      -- Resolve every source track before touching the managed playlist. A failed
      -- preflight must not create, clear, write, or start a playlist.
      set resolvedTracks to {}
      set resolvedPersistentIDs to {}
      set resolutionStatuses to {}
      set replacePreflightFailed to false
      set trackIndex to 1
      set argumentIndex to 4
      repeat while argumentIndex <= argvCount
        set desiredTitle to item argumentIndex of argv
        set desiredArtist to item (argumentIndex + 1) of argv
        set desiredAlbum to item (argumentIndex + 2) of argv
        try
          if desiredArtist is "" and desiredAlbum is "" then
            set matchingTracks to (every track of library playlist 1 whose name is desiredTitle)
          else if desiredArtist is "" then
            set matchingTracks to (every track of library playlist 1 whose name is desiredTitle and album is desiredAlbum)
          else if desiredAlbum is "" then
            set matchingTracks to (every track of library playlist 1 whose name is desiredTitle and artist is desiredArtist)
          else
            set matchingTracks to (every track of library playlist 1 whose name is desiredTitle and artist is desiredArtist and album is desiredAlbum)
          end if

          if (count of matchingTracks) is 0 then
            set end of resolutionStatuses to "missing"
            set replacePreflightFailed to true
          else if (count of matchingTracks) is greater than 1 then
            set end of resolutionStatuses to "ambiguous"
            set replacePreflightFailed to true
          else
            set sourceTrack to item 1 of matchingTracks
            set sourcePersistentID to persistent ID of sourceTrack
            set end of resolvedTracks to sourceTrack
            set end of resolvedPersistentIDs to sourcePersistentID
            set end of resolutionStatuses to "resolved"
          end if
        on error
          set end of resolutionStatuses to "resolution_failed"
          set replacePreflightFailed to true
        end try
        set trackIndex to trackIndex + 1
        set argumentIndex to argumentIndex + 3
      end repeat

      if replacePreflightFailed then
        set resultIndex to 1
        repeat with resolutionStatus in resolutionStatuses
          if contents of resolutionStatus is "resolved" then
            set itemStatus to "not_applied"
          else
            set itemStatus to contents of resolutionStatus
          end if
          set end of resultLines to ((resultIndex as text) & (ASCII character 9) & itemStatus)
          set resultIndex to resultIndex + 1
        end repeat
        set end of resultLines to ("preflight" & (ASCII character 9) & "failed")
      else
        set end of resultLines to ("preflight" & (ASCII character 9) & "passed")
        set matchingPlaylists to (every user playlist whose name is playlistName)
        if (count of matchingPlaylists) is 0 then
          set targetPlaylist to make new user playlist with properties {name:playlistName}
        else
          set targetPlaylist to item 1 of matchingPlaylists
        end if

        try
          delete every track of targetPlaylist
        on error
          error "unable to clear managed playlist"
        end try

        set trackIndex to 1
        repeat with sourceTrack in resolvedTracks
          set sourcePersistentID to item trackIndex of resolvedPersistentIDs
          set existingTracks to (every track of targetPlaylist whose persistent ID is sourcePersistentID)
          if (count of existingTracks) is 0 then
            try
              duplicate contents of sourceTrack to targetPlaylist
              set end of resultLines to ((trackIndex as text) & (ASCII character 9) & "added")
            on error
              set end of resultLines to ((trackIndex as text) & (ASCII character 9) & "failed")
            end try
          else
            set end of resultLines to ((trackIndex as text) & (ASCII character 9) & "already_present")
          end if
          set trackIndex to trackIndex + 1
        end repeat

        if shouldStartPlayback is "true" then
          try
            play targetPlaylist
            set end of resultLines to ("playback" & (ASCII character 9) & "started")
          on error
            set end of resultLines to ("playback" & (ASCII character 9) & "failed")
          end try
        end if
      end if
    else
      set matchingPlaylists to (every user playlist whose name is playlistName)
      if (count of matchingPlaylists) is 0 then
        set targetPlaylist to make new user playlist with properties {name:playlistName}
      else
        set targetPlaylist to item 1 of matchingPlaylists
      end if

      set trackIndex to 1
      set argumentIndex to 4
      repeat while argumentIndex <= argvCount
        set desiredTitle to item argumentIndex of argv
        set desiredArtist to item (argumentIndex + 1) of argv
        set desiredAlbum to item (argumentIndex + 2) of argv
        if desiredArtist is "" and desiredAlbum is "" then
          set matchingTracks to (every track of library playlist 1 whose name is desiredTitle)
        else if desiredArtist is "" then
          set matchingTracks to (every track of library playlist 1 whose name is desiredTitle and album is desiredAlbum)
        else if desiredAlbum is "" then
          set matchingTracks to (every track of library playlist 1 whose name is desiredTitle and artist is desiredArtist)
        else
          set matchingTracks to (every track of library playlist 1 whose name is desiredTitle and artist is desiredArtist and album is desiredAlbum)
        end if

        if (count of matchingTracks) is 0 then
          set end of resultLines to ((trackIndex as text) & (ASCII character 9) & "missing")
        else if (count of matchingTracks) is greater than 1 then
          set end of resultLines to ((trackIndex as text) & (ASCII character 9) & "ambiguous")
        else
          set sourceTrack to item 1 of matchingTracks
          set sourcePersistentID to persistent ID of sourceTrack
          set existingTracks to (every track of targetPlaylist whose persistent ID is sourcePersistentID)
          if (count of existingTracks) is 0 then
            try
              duplicate sourceTrack to targetPlaylist
              set end of resultLines to ((trackIndex as text) & (ASCII character 9) & "added")
            on error
              set end of resultLines to ((trackIndex as text) & (ASCII character 9) & "failed")
            end try
          else
            set end of resultLines to ((trackIndex as text) & (ASCII character 9) & "already_present")
          end if
        end if
        set trackIndex to trackIndex + 1
        set argumentIndex to argumentIndex + 3
      end repeat

      if shouldStartPlayback is "true" then
        try
          play targetPlaylist
          set end of resultLines to ("playback" & (ASCII character 9) & "started")
        on error
          set end of resultLines to ("playback" & (ASCII character 9) & "failed")
        end try
      end if
    end if
  end tell

  set text item delimiters to linefeed
  return resultLines as text
end run
`
}

export function parseManagedPlaylistResult(output, tracks) {
  const results = tracks.map((track, index) => ({
    index,
    title: track.title,
    artist: track.artist,
    catalogId: track.catalogId,
    status: 'failed',
  }))
  let playback = 'not_requested'
  let preflight = 'not_requested'
  for (const line of String(output ?? '').split(/\r?\n/)) {
    const [key, status] = line.split('\t', 2)
    if (key === 'playback') {
      playback = status === 'started' ? 'started' : 'failed'
      continue
    }
    if (key === 'preflight') {
      if (status === 'passed' || status === 'failed') preflight = status
      continue
    }
    const index = Number(key) - 1
    if (Number.isInteger(index) && index >= 0 && index < results.length && ['added', 'already_present', 'missing', 'ambiguous', 'resolution_failed', 'not_applied', 'failed'].includes(status)) {
      results[index].status = status
    }
  }
  return { results, playback, preflight }
}

export async function runAppleScript(script, args, options = {}) {
  if (platform !== 'darwin') {
    throw new AppleMusicAutomationError('unsupported_platform', 'Apple Music 本机适配器仅支持 macOS')
  }
  const executable = options.executable ?? '/usr/bin/osascript'
  const timeoutMs = Number.isInteger(options.timeoutMs) ? options.timeoutMs : 45_000
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['-l', 'AppleScript', '-e', script, '--', ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timeout = setTimeout(() => {
      child.kill('SIGTERM')
      finish(new AppleMusicAutomationError('timeout', 'Music 自动化操作超时'))
    }, timeoutMs)
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (error) reject(error)
      else resolve(value)
    }
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.once('error', () => finish(new AppleMusicAutomationError('adapter_unavailable', '无法启动 macOS Music 自动化组件')))
    child.once('close', (code) => {
      if (code === 0) {
        finish(null, stdout.trim())
        return
      }
      const safeDetail = stderr.replace(/[\r\n]+/g, ' ').trim().slice(0, 400)
      finish(new AppleMusicAutomationError('music_operation_failed', safeDetail || 'Music 未能完成操作'))
    })
  })
}

export async function executeManagedAppleMusicPlaylist(payload, options = {}) {
  const action = normalizeAppleMusicAction(payload)
  const playlistName = action.playlistName
  const scriptArgs = [playlistName, action.mode, String(action.startPlayback)]
  for (const track of action.tracks) {
    scriptArgs.push(track.title, track.artist, track.album)
  }
  const execute = options.executeAppleScript ?? runAppleScript
  const output = await execute(managedPlaylistAppleScript(), scriptArgs, options)
  const parsed = parseManagedPlaylistResult(output, action.tracks)
  const completedCount = parsed.results.filter((item) => item.status === 'added' || item.status === 'already_present').length
  const missingCount = parsed.results.filter((item) => item.status === 'missing').length
  const ambiguousCount = parsed.results.filter((item) => item.status === 'ambiguous').length
  const skippedCount = parsed.results.filter((item) => item.status === 'not_applied').length
  const failedCount = parsed.results.filter((item) => item.status === 'failed' || item.status === 'resolution_failed').length
    + (parsed.playback === 'failed' ? 1 : 0)
  const replacePreflightFailed = action.mode === 'replace' && parsed.preflight === 'failed'
  return {
    adapter: 'macos_music_applescript',
    playlistName,
    target: 'managed_playlist',
    mode: action.mode,
    playback: parsed.playback,
    preflight: parsed.preflight,
    replacePreflightFailed,
    totalCount: parsed.results.length,
    completedCount,
    missingCount,
    ambiguousCount,
    skippedCount,
    failedCount,
    status: replacePreflightFailed
      ? 'failed'
      : failedCount > 0
      ? (completedCount > 0 ? 'partial' : 'failed')
      : (missingCount > 0 || ambiguousCount > 0 ? 'partial' : 'completed'),
    results: parsed.results,
  }
}

export function appleMusicAdapterCapabilities() {
  return {
    adapter: 'macos_music_applescript',
    platform: 'macos',
    supportedActions: ['apple_music.playlist'],
    supportedTargets: ['managed_playlist'],
    unsupportedTargets: ['current_queue', 'up_next'],
    maxTracksPerJob: MAX_APPLE_MUSIC_TRACKS_PER_JOB,
    requires: ['macOS Automation permission for Music', 'exactly one matching track in the local Music library'],
  }
}
