import { describe, expect, it } from 'vitest'
import { validateCommandPayload } from '../shared/commandSchemas.mjs'

describe('source command contracts', () => {
  it('normalizes code repository snapshot options and limits', () => {
    expect(validateCommandPayload('snapshot_code_repository', {
      source: 'https://example.com/team/repository.git',
      ref: 'main',
      options: {
        splitMode: 'symbol',
        includeGlobs: ['src/**'],
        excludeGlobs: ['**/*.generated.ts'],
      },
      limits: {
        maxFiles: 800,
        maxArchiveBytes: 64 * 1024 * 1024,
      },
    })).toMatchObject({
      source: 'https://example.com/team/repository.git',
      ref: 'main',
      options: {
        splitMode: 'symbol',
        includeGlobs: ['src/**'],
        excludeGlobs: ['**/*.generated.ts'],
      },
      limits: {
        maxFiles: 800,
        maxArchiveBytes: 64 * 1024 * 1024,
      },
    })
  })

  it('rejects unsupported split modes and unsafe limit values', () => {
    expect(() => validateCommandPayload('snapshot_code_repository', {
      source: 'https://example.com/repository.git',
      options: { splitMode: 'line' },
    })).toThrow(/代码拆分方式/)
    expect(() => validateCommandPayload('snapshot_code_repository', {
      source: 'https://example.com/repository.git',
      limits: { maxArchiveBytes: 100 },
    })).toThrow(/仓库快照大小/)
  })
})
