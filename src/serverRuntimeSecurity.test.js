import { Buffer } from 'node:buffer'
import { describe, expect, it } from 'vitest'
import {
  createBackupZip,
  restoreBackupZip,
} from '../server/runtime/backup-zip.mjs'
import {
  normalizeOpenCapabilitySettings,
  resolveOpenCapabilitySettingsWithCurrent,
} from '../server/runtime/open-capabilities.mjs'

describe('server runtime security guards', () => {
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
})
