import { describe, expect, it } from 'vitest'
import { describeBaziResult } from './presentation'
import { formatBaziResultText } from './result'
import { calculateBazi } from './solver'
import type { CalendarInput } from './types'

const exactInput: CalendarInput = {
  date: { year: 2026, month: 7, day: 17 },
  time: { kind: 'observed', time: { hour: 12, minute: 0, second: 0 }, resolution: 'second' },
  zoneId: 'Asia/Shanghai',
}

describe('calendar result presentation', () => {
  it('explains a unique exact result', async () => {
    const explanation = describeBaziResult(await calculateBazi(exactInput))
    expect(explanation.timeHandling).toContain('记录到秒')
    expect(explanation.candidateReason).toContain('唯一结果')
    expect(explanation.confidence).toContain('可信度高')
  })

  it('explains why unknown time creates candidates', async () => {
    const result = await calculateBazi({ ...exactInput, time: { kind: 'unknown' } })
    const explanation = describeBaziResult(result)
    expect(result.candidates.length).toBeGreaterThan(1)
    expect(explanation.timeHandling).toContain('全部真实时间')
    expect(explanation.candidateReason).toContain('时辰')
  })

  it('keeps historical timezone uncertainty visible', async () => {
    const result = await calculateBazi({ ...exactInput, date: { year: 1900, month: 1, day: 1 } })
    expect(describeBaziResult(result).confidence).toContain('历史地区时区')
  })

  it('includes the same explanation in text exports', async () => {
    const text = formatBaziResultText(await calculateBazi(exactInput))
    expect(text).toContain('计算说明：')
    expect(text).toContain('当前采用子初换日')
    expect(text).toContain('午时 ·')
    expect(text).toContain('适用时间：2026-07-17 12:00:00 — 2026-07-17 12:00:01')
    expect(text).toContain('计算档案：')
  })
})
