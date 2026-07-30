import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildReleasePreflight,
  compareSemanticVersions,
  evaluateReleaseState,
  normalizeReleaseManifest,
} from './release-center.mjs'

test('semantic version comparison handles stable and prerelease channels', () => {
  assert.equal(compareSemanticVersions('1.2.0', '1.1.9'), 1)
  assert.equal(compareSemanticVersions('1.2.0-beta.2', '1.2.0-beta.10') < 0, true)
  assert.equal(compareSemanticVersions('1.2.0', '1.2.0-rc.1'), 1)
})

test('release state applies channel, administrator delay, and compatibility', () => {
  const manifest = normalizeReleaseManifest({
    schemaVersion: 1,
    channels: {
      stable: {
        version: '1.2.0',
        publishedAt: '2026-07-29T00:00:00.000Z',
        minimumCloudVersion: '1.0.0',
        minimumClientVersion: '1.0.0',
        targetSchemaVersion: 42,
      },
      beta: { version: '1.3.0-beta.1', publishedAt: '2026-07-30T00:00:00.000Z' },
    },
  })
  const state = evaluateReleaseState({
    policy: { channel: 'stable', deferDays: 3 },
    manifest,
    current: '1.0.0',
    clientVersion: '1.0.0',
    now: Date.parse('2026-07-30T00:00:00.000Z'),
  })
  assert.equal(state.release.version, '1.2.0')
  assert.equal(state.update.detected, true)
  assert.equal(state.update.available, false)
  assert.equal(state.update.deferred, true)
  assert.equal(state.compatibility.status, 'compatible')
})

test('administrator delay also applies to a release without publisher timestamp', () => {
  const state = evaluateReleaseState({
    policy: { channel: 'stable', deferDays: 7 },
    manifest: normalizeReleaseManifest({
      schemaVersion: 1,
      channels: { stable: { version: '1.1.0' } },
    }),
    current: '1.0.0',
    firstSeenAt: '2026-07-29T00:00:00.000Z',
    now: Date.parse('2026-07-30T00:00:00.000Z'),
  })
  assert.equal(state.update.deferred, true)
  assert.equal(state.update.deferredUntil, '2026-08-05T00:00:00.000Z')
})

test('preflight blocks incompatible migrations and insufficient disk', () => {
  const center = evaluateReleaseState({
    policy: {},
    manifest: normalizeReleaseManifest({
      schemaVersion: 1,
      channels: {
        stable: {
          version: '2.0.0',
          minimumSchemaVersion: 50,
          sizeBytes: 1024,
        },
      },
    }),
    current: '1.0.0',
  })
  const preflight = buildReleasePreflight(center, {
    database: { ok: true },
    disk: { freeBytes: 1024 },
    migration: { ok: true, currentVersion: 42, latestVersion: 42, pendingCount: 0 },
  })
  assert.equal(preflight.ok, false)
  assert.equal(preflight.checks.find((check) => check.code === 'migration').status, 'blocked')
  assert.equal(preflight.checks.find((check) => check.code === 'disk').status, 'blocked')
})
