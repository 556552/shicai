import { Buffer } from 'node:buffer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createBackupZip,
  restoreBackupZip,
} from '../server/runtime/backup-zip.mjs'
import {
  normalizeOpenCapabilitySettings,
  resolveOpenCapabilitySettingsWithCurrent,
  testOpenWebhook,
} from '../server/runtime/open-capabilities.mjs'
import { evaluateDiskHealth, publicHealthStatus } from '../server/runtime/ops.mjs'

describe('server runtime security guards', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('rejects webhook URLs outside HTTP and HTTPS', () => {
    expect(() => normalizeOpenCapabilitySettings({
      webhook: { enabled: true, url: 'file:///etc/passwd' },
    })).toThrow(/HTTP\/HTTPS/)
    expect(() => normalizeOpenCapabilitySettings({
      webhook: { enabled: true, url: 'https://user:pass@example.com/hook' },
    })).toThrow(/用户名或密码/)
  })

  it('rejects local and private webhook hosts by default', () => {
    expect(() => normalizeOpenCapabilitySettings({
      webhook: { enabled: true, url: 'http://127.0.0.1:8080/hook' },
    })).toThrow(/本机或内网/)
    expect(() => normalizeOpenCapabilitySettings({
      webhook: { enabled: true, url: 'http://192.168.1.10/hook' },
    })).toThrow(/本机或内网/)
    expect(() => normalizeOpenCapabilitySettings({
      webhook: { enabled: true, url: 'http://[::ffff:127.0.0.1]/hook' },
    })).toThrow(/本机或内网/)
    expect(() => normalizeOpenCapabilitySettings({
      webhook: { enabled: true, url: 'http://[fe90::1]/hook' },
    })).toThrow(/本机或内网/)
    expect(() => normalizeOpenCapabilitySettings({
      webhook: { enabled: true, url: 'http://[fec0::1]/hook' },
    })).toThrow(/本机或内网/)
    expect(() => normalizeOpenCapabilitySettings({
      webhook: { enabled: true, url: 'http://localhost./hook' },
    })).toThrow(/本机或内网/)
  })

  it('does not follow webhook redirects around target validation', async () => {
    const fetchMock = vi.fn(async () => new Response(null, {
      status: 302,
      headers: { location: 'http://127.0.0.1/internal' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(testOpenWebhook({
      webhook: {
        enabled: true,
        url: 'http://8.8.8.8/hook',
        secret: '',
        events: ['*'],
      },
    })).rejects.toThrow(/不允许重定向/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual' })
  })

  it('preserves configured webhook secrets when testing masked settings', () => {
    const settings = resolveOpenCapabilitySettingsWithCurrent({
      webhook: {
        enabled: true,
        url: 'https://example.com/hook',
        secret: '',
        secretConfigured: true,
      },
    }, {
      webhook: {
        enabled: true,
        url: 'https://example.com/hook',
        secret: 'existing-secret',
        events: ['*'],
      },
    })

    expect(settings.webhook.secret).toBe('existing-secret')
  })

  it('restores ZIP assets on demand through the archive reader', async () => {
    const archive = await createBackupZip(null, {
      async createBackupData(_conn, options) {
        options.zipFiles.set('assets/used.txt', Buffer.from('used'))
        options.zipFiles.set('assets/unused.txt', Buffer.from('unused'))
        return {
          version: 1,
          assetBytes: 4,
          warnings: [],
          assets: [{ assetPath: 'assets/used.txt' }],
        }
      },
    })
    const restored = await restoreBackupZip(null, archive.buffer, {
      async restoreBackupData(_conn, backup, helpers) {
        const value = await helpers.readAssetBase64(backup.assets[0])
        expect(value).toBe(Buffer.from('used').toString('base64'))
        return 7
      },
    })

    expect(restored.defaultGroupId).toBe(7)
  })

  it('reports high disk usage before the free-space reserve is exhausted', () => {
    const status = evaluateDiskHealth(
      { freeBytes: 6 * 1024 ** 3, totalBytes: 100 * 1024 ** 3 },
      { minimumFreeBytes: 1024 ** 3, maximumUsedPercent: 90 },
    )

    expect(status.ok).toBe(false)
    expect(status.usedPercent).toBe(94)
    expect(status.message).toContain('90%')
  })

  it('keeps public health ready when disk capacity needs attention', async () => {
    const health = await publicHealthStatus({
      service: 'random-token-studio',
      database: { ok: true },
      disk: { ok: false, usedPercent: 94 },
      migration: { ok: true, currentVersion: 25, latestVersion: 25 },
      backup: null,
      remoteBackup: { enabled: false, ok: true },
      alerts: [],
    })

    expect(health.ok).toBe(true)
    expect(health.checks.disk).toMatchObject({ ok: false, status: 'warning', usedPercent: 94 })
  })
})
