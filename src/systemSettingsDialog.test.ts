import { describe, expect, it } from 'vitest'
import { normalizeDbConfigProfiles } from './modules/systemSettingsDialog'

describe('database profile storage normalization', () => {
  it('keeps valid profiles and rejects malformed local data', () => {
    const profiles = normalizeDbConfigProfiles([
      null,
      { id: 'broken', config: 'mysql' },
      {
        id: 'mysql-profile',
        name: ' 公共数据库 ',
        config: {
          driver: 'mysql',
          host: 'db.example.com',
          port: 99999,
          user: 'reader',
          password: 'must-not-survive',
          database: 'materials',
        },
      },
    ])
    expect(profiles).toHaveLength(1)
    expect(profiles[0]?.id).toBe('mysql-profile')
    expect(profiles[0]?.name).toBe('公共数据库')
    expect(profiles[0]?.config.driver).toBe('mysql')
    expect(profiles[0]?.config.port).toBe(65535)
    expect(profiles[0]?.config.password).toBe('')
  })
})
