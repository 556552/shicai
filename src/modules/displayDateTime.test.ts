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

  it('renders ISO timestamps in the device clock without exposing UTC serialization', () => {
    // 用本地日历创建同一时刻，断言在不同 TZ 进程中保持同样的用户墙钟表示。
    const iso = new Date(2026, 10, 11, 22, 19, 51, 128).toISOString()
    expect(formatDisplayDateTime(iso)).toBe('2026-11-11 22:19:51')
    expect(formatDisplayDateTime('2026-11-11T22:19:51.128+08:00'))
      .toBe(formatDisplayDateTime('2026-11-11T14:19:51.128Z'))
  })

  it.each([null, undefined, '', '   ', 'not-a-date'])('preserves safe fallback for %s', (value) => {
    expect(parseStoredDateTime(value)).toBeNull()
    expect(formatDisplayDateTime(value)).toBe(value?.trim() ?? '')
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
