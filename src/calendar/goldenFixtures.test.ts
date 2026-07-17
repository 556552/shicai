import { describe, expect, it } from 'vitest'
import dayBoundaryFixture from '../../fixtures/calendar/day-boundary.json'
import fixedPillarsFixture from '../../fixtures/calendar/fixed-pillars.json'
import hourBoundaryFixture from '../../fixtures/calendar/hour-boundary.json'
import manifestFixture from '../../fixtures/calendar/manifest.json'
import monthBoundaryFixture from '../../fixtures/calendar/month-boundary.json'
import timezoneFixture from '../../fixtures/calendar/timezone.json'
import yearBoundaryFixture from '../../fixtures/calendar/year-boundary.json'
import { pillarsKey } from './pillars'
import { SUPPORTED_BAZI_RULE_PROFILES } from './rules'
import { calculateBazi } from './solver'
import { civilToInstants, formatInstant } from './time'
import type { BaziRuleProfileId, CalendarInput, CivilDate, CivilTime } from './types'

type EngineFixtureVector = {
  id: string
  input: CalendarInput
  ruleId: BaziRuleProfileId
  expected: {
    candidateCount: number
    pillars: string[]
  }
}

type EngineFixtureFile = {
  schemaVersion: string
  vectorCount: number
  vectors: EngineFixtureVector[]
}

type TimezoneFixtureVector = {
  id: string
  local: {
    date: CivilDate
    time: CivilTime
    zoneId: string
  }
  expectedInstants: string[]
}

const engineFixtures = [
  fixedPillarsFixture,
  yearBoundaryFixture,
  monthBoundaryFixture,
  dayBoundaryFixture,
  hourBoundaryFixture,
] as unknown as EngineFixtureFile[]

describe('frozen Calendar Engine V1 fixtures', () => {
  it('contains at least 100 immutable vectors with consistent manifests', () => {
    const engineCount = engineFixtures.reduce((total, fixture) => total + fixture.vectors.length, 0)
    const timezoneCount = timezoneFixture.vectors.length
    expect(manifestFixture.schemaVersion).toBe('calendar-golden-manifest-v1')
    expect(manifestFixture.totalVectors).toBe(engineCount + timezoneCount)
    expect(manifestFixture.totalVectors).toBeGreaterThanOrEqual(100)
    for (const fixture of engineFixtures) {
      expect(fixture.schemaVersion).toBe('calendar-golden-v1')
      expect(fixture.vectorCount).toBe(fixture.vectors.length)
    }
  })

  it('matches all frozen four-pillar and boundary expectations', async () => {
    for (const fixture of engineFixtures) {
      for (const vector of fixture.vectors) {
        const result = await calculateBazi(vector.input, SUPPORTED_BAZI_RULE_PROFILES[vector.ruleId])
        expect(result.candidates.length, vector.id).toBe(vector.expected.candidateCount)
        expect(result.candidates.map((candidate) => pillarsKey(candidate.pillars)), vector.id)
          .toEqual(vector.expected.pillars)
      }
    }
  })

  it('matches pinned fractional-offset, gap and overlap expectations', () => {
    const vectors = timezoneFixture.vectors as unknown as TimezoneFixtureVector[]
    for (const vector of vectors) {
      const instants = civilToInstants(vector.local.date, vector.local.time, vector.local.zoneId)
      expect(instants.map(formatInstant), vector.id).toEqual(vector.expectedInstants)
    }
  })

  it('produces a stable fingerprint for the same frozen calculation', async () => {
    const vector = engineFixtures[0].vectors[0]
    const rule = SUPPORTED_BAZI_RULE_PROFILES[vector.ruleId]
    const first = await calculateBazi(vector.input, rule)
    const second = await calculateBazi(vector.input, rule)
    expect(first.fingerprint).toBe(second.fingerprint)
    expect(first.createdAt).not.toBe('')
  })
})
