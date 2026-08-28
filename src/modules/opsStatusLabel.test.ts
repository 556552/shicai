import { describe, expect, it } from 'vitest'
import { opsStatusSummaryLabel } from './opsStatusLabel'

describe('opsStatusSummaryLabel', () => {
  it('distinguishes pending, healthy and disk alerts', () => {
    expect(opsStatusSummaryLabel(null)).toBe('正在检查')
    expect(opsStatusSummaryLabel({ ok: true } as never)).toBe('运维正常')
    expect(opsStatusSummaryLabel({
      ok: false,
      disk: { ok: false, usedPercent: 92 },
    } as never)).toBe('磁盘告警')
    expect(opsStatusSummaryLabel({
      ok: false,
      disk: { ok: true, usedPercent: 40 },
      memory: { ok: false, usedPercent: 93 },
    } as never)).toBe('内存告警')
    expect(opsStatusSummaryLabel({
      ok: false,
      disk: { ok: true, usedPercent: 40 },
      database: { ok: false },
    } as never)).toBe('数据库异常')
    expect(opsStatusSummaryLabel({
      ok: false,
      alerts: [{ id: 'disk' }],
    } as never)).toBe('有告警')
  })
})
