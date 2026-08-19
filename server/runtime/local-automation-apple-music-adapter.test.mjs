import assert from 'node:assert/strict'
import test from 'node:test'
import {
  APPLE_MUSIC_MANAGED_PLAYLIST_PREFIX,
  AppleMusicAutomationError,
  executeManagedAppleMusicPlaylist,
  managedPlaylistName,
  normalizeAppleMusicAction,
  parseManagedPlaylistResult,
} from '../../scripts/local-automation-apple-music.mjs'

test('managed playlist names do not expose run identifiers', () => {
  const name = managedPlaylistName('run:private-user-input')
  assert.match(name, new RegExp(`^${APPLE_MUSIC_MANAGED_PLAYLIST_PREFIX}-[a-f0-9]{16}$`))
  assert.equal(name.includes('private'), false)
})

test('the adapter rejects direct current-queue automation', () => {
  assert.throws(() => normalizeAppleMusicAction({
    operation: 'apple_music.playlist',
    target: 'current_queue',
    runId: 'job-1',
    tracks: [{ title: 'Song' }],
  }), (error) => error instanceof AppleMusicAutomationError && error.code === 'unsupported_target')
})

test('the adapter refuses a non-managed playlist name even for an allowed action', () => {
  assert.throws(() => normalizeAppleMusicAction({
    operation: 'apple_music.playlist',
    target: 'managed_playlist',
    runId: 'job-1',
    playlistName: '私人收藏',
    tracks: [{ title: 'Song' }],
  }), (error) => error instanceof AppleMusicAutomationError && error.code === 'unsafe_playlist')
})

test('the adapter parses item-level Music results without trusting arbitrary output', () => {
  const result = parseManagedPlaylistResult('1\tadded\n2\tambiguous\nplayback\tstarted\nnot-a-row\tunknown', [
    { title: 'A', artist: '', catalogId: '' },
    { title: 'B', artist: 'Artist', catalogId: '' },
  ])
  assert.deepEqual(result, {
    playback: 'started',
    preflight: 'not_requested',
    results: [
      { index: 0, title: 'A', artist: '', catalogId: '', status: 'added' },
      { index: 1, title: 'B', artist: 'Artist', catalogId: '', status: 'ambiguous' },
    ],
  })
})

test('the adapter parses replace preflight results including safe non-mutation items', () => {
  const result = parseManagedPlaylistResult('1\tmissing\n2\tambiguous\n3\tnot_applied\n4\tresolution_failed\npreflight\tfailed', [
    { title: 'A', artist: '', catalogId: '' },
    { title: 'B', artist: '', catalogId: '' },
    { title: 'C', artist: '', catalogId: '' },
    { title: 'D', artist: '', catalogId: '' },
  ])
  assert.equal(result.preflight, 'failed')
  assert.deepEqual(result.results.map((item) => item.status), [
    'missing',
    'ambiguous',
    'not_applied',
    'resolution_failed',
  ])
})

test('the adapter invokes a fixed script with metadata as argv', async () => {
  let received = null
  const result = await executeManagedAppleMusicPlaylist({
    operation: 'apple_music.playlist',
    runId: 'job-1',
    playlistName: '蓍蔡自动播放 - 周末播放列表',
    mode: 'replace',
    startPlayback: true,
    tracks: [{ title: 'A; tell application "Finder"', artist: 'Artist', album: 'Album' }],
  }, {
    executeAppleScript: async (script, args) => {
      received = { script, args }
      return 'preflight\tpassed\n1\tadded\nplayback\tstarted'
    },
  })
  assert.ok(received.script.includes('tell application "Music"'))
  assert.equal(received.script.includes('A; tell application'), false)
  assert.equal(received.args[0], '蓍蔡自动播放 - 周末播放列表')
  assert.deepEqual(received.args.slice(-3), ['A; tell application "Finder"', 'Artist', 'Album'])
  assert.equal(result.status, 'completed')
  assert.equal(result.playback, 'started')
  assert.equal(result.replacePreflightFailed, false)
})

test('replace preflight failure returns all item results without playlist mutations or playback', async () => {
  let received = null
  const result = await executeManagedAppleMusicPlaylist({
    operation: 'apple_music.playlist',
    runId: 'job-replace-preflight',
    playlistName: '蓍蔡自动播放 - 原子预检',
    mode: 'replace',
    startPlayback: true,
    tracks: [
      { title: 'Missing song' },
      { title: 'Ambiguous song', artist: 'Artist' },
      { title: 'Resolved song', artist: 'Artist', album: 'Album' },
      { title: 'Resolution error song', artist: 'Artist', album: 'Album' },
    ],
  }, {
    executeAppleScript: async (script, args) => {
      received = { script, args }
      return '1\tmissing\n2\tambiguous\n3\tnot_applied\n4\tresolution_failed\npreflight\tfailed'
    },
  })

  assert.equal(result.status, 'failed')
  assert.equal(result.preflight, 'failed')
  assert.equal(result.replacePreflightFailed, true)
  assert.equal(result.playback, 'not_requested')
  assert.equal(result.completedCount, 0)
  assert.equal(result.skippedCount, 1)
  assert.equal(result.failedCount, 1)
  assert.deepEqual(result.results.map((item) => item.status), ['missing', 'ambiguous', 'not_applied', 'resolution_failed'])

  const failedBranchStart = received.script.indexOf('if replacePreflightFailed then')
  const successfulPreflightMarker = received.script.indexOf('set end of resultLines to ("preflight" & (ASCII character 9) & "passed")')
  assert.ok(failedBranchStart >= 0)
  assert.ok(successfulPreflightMarker > failedBranchStart)
  const failedBranch = received.script.slice(failedBranchStart, successfulPreflightMarker)
  for (const mutation of [
    'make new user playlist',
    'delete every track of targetPlaylist',
    'duplicate contents of sourceTrack to targetPlaylist',
    'play targetPlaylist',
  ]) {
    assert.equal(failedBranch.includes(mutation), false)
    assert.ok(received.script.indexOf(mutation, successfulPreflightMarker) > successfulPreflightMarker)
  }
  assert.deepEqual(received.args.slice(0, 3), ['蓍蔡自动播放 - 原子预检', 'replace', 'true'])
})

test('append retains per-track partial behavior after the replace preflight change', async () => {
  const result = await executeManagedAppleMusicPlaylist({
    operation: 'apple_music.playlist',
    runId: 'job-append-partial',
    playlistName: '蓍蔡自动播放 - 追加',
    mode: 'append',
    tracks: [{ title: 'Present' }, { title: 'Missing' }],
  }, {
    executeAppleScript: async () => '1\tadded\n2\tmissing',
  })
  assert.equal(result.status, 'partial')
  assert.equal(result.preflight, 'not_requested')
  assert.equal(result.replacePreflightFailed, false)
  assert.deepEqual(result.results.map((item) => item.status), ['added', 'missing'])
})

test('strict matching requires the artist and album needed to avoid same-title ambiguity', () => {
  assert.throws(() => normalizeAppleMusicAction({
    operation: 'apple_music.playlist',
    target: 'managed_playlist',
    runId: 'job-1',
    playlistName: '蓍蔡自动播放 - 严格匹配',
    matchStrategy: 'strict',
    tracks: [{ title: 'Song', artist: 'Artist' }],
  }), (error) => error instanceof AppleMusicAutomationError && error.code === 'invalid_payload')
})
