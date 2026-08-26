import { describe, expect, it } from 'vitest'
import { formatDisplayDateTime, parseStoredDateTime } from './displayDateTime'

describe('displayDateTime', () => {
  it('treats naive SQLite timestamps as UTC', () => {
    const date = parseStoredDateTime('2026-08-26 01:41:12', 'sqlite')
    expect(date?.toISOString()).toBe('2026-08-26T01:41:12.000Z')
  })

  it('keeps ISO timestamps timezone-aware', () => {
    expect(parseStoredDateTime('2026-08-26T01:41:12Z')?.toISOString()).toBe('2026-08-26T01:41:12.000Z')
  })

  it('renders sqlite UTC history in local clock', () => {
    const date = parseStoredDateTime('2026-08-26 01:41:12', 'sqlite')
    const formatted = formatDisplayDateTime('2026-08-26 01:41:12', 'sqlite')
    expect(date?.getTime()).toBe(Date.parse('2026-08-26T01:41:12.000Z'))
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    if ((date?.getTimezoneOffset() ?? 0) !== 0) {
      expect(formatted).not.toBe('2026-08-26 01:41:12')
    }
  })
})
