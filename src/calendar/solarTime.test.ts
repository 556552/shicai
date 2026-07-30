import { describe, expect, it } from 'vitest'
import { calculateBazi } from './solver'
import {
  instantToTrueSolarCivil,
  trueSolarCivilToInstant,
} from './solarTime'
import { civilToInstants } from './time'
import { TRUE_SOLAR_BAZI_RULE } from './types'

describe('true solar time', () => {
  it('round-trips an apparent-solar civil boundary within one second', () => {
    const date = { year: 2026, month: 7, day: 30 }
    const time = { hour: 13, minute: 0, second: 0 }
    const instant = trueSolarCivilToInstant(date, time, 104.0668)
    const resolved = instantToTrueSolarCivil(instant, 104.0668)
    expect(resolved.date).toEqual(date)
    expect(resolved.time).toEqual(time)
  })

  it('uses longitude and equation of time for the hour pillar while preserving the legal input instant', async () => {
    const input = {
      date: { year: 2026, month: 7, day: 30 },
      time: { kind: 'observed', time: { hour: 13, minute: 30, second: 0 }, resolution: 'second' },
      zoneId: 'Asia/Shanghai',
      birthplace: { name: '成都', longitude: 104.0668, latitude: 30.5728 },
    } as const
    const result = await calculateBazi(input, TRUE_SOLAR_BAZI_RULE)
    const [legalInstant] = civilToInstants(input.date, input.time.time, input.zoneId)
    const solarCivil = instantToTrueSolarCivil(legalInstant, input.birthplace.longitude)
    expect(solarCivil.time.hour).toBe(12)
    expect(result.candidates[0].pillars.hour.branch).toBe('午')
    expect(result.trueSolarTime?.ranges[0].correctionMinutesAtStart).toBeLessThan(-60)
    expect(result.warnings.some((warning) => warning.includes('真太阳时'))).toBe(true)
  })

  it('requires longitude only for true-solar rule profiles', async () => {
    await expect(calculateBazi({
      date: { year: 2026, month: 7, day: 30 },
      time: { kind: 'unknown' },
      zoneId: 'Asia/Shanghai',
    }, TRUE_SOLAR_BAZI_RULE)).rejects.toThrow('出生地经度')
  })
})
