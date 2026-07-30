import { calendarError } from './errors'
import {
  MIDNIGHT_BAZI_RULE,
  STANDARD_BAZI_RULE,
  TRUE_SOLAR_BAZI_RULE,
  TRUE_SOLAR_MIDNIGHT_BAZI_RULE,
  type BaziTimeBasis,
  type BaziRuleProfile,
  type BaziRuleProfileId,
  type DayBoundaryStrategy,
} from './types'

export const SUPPORTED_BAZI_RULE_PROFILES: Readonly<Record<BaziRuleProfileId, BaziRuleProfile>> = Object.freeze({
  standard_bazi_v1: STANDARD_BAZI_RULE,
  midnight_day_v1: MIDNIGHT_BAZI_RULE,
  true_solar_bazi_v1: TRUE_SOLAR_BAZI_RULE,
  true_solar_midnight_v1: TRUE_SOLAR_MIDNIGHT_BAZI_RULE,
})

export function findBaziRuleProfile(dayBoundary: DayBoundaryStrategy, timeBasis: BaziTimeBasis) {
  const profile = Object.values(SUPPORTED_BAZI_RULE_PROFILES).find(
    (candidate) => candidate.dayBoundary === dayBoundary && candidate.timeBasis === timeBasis,
  )
  if (!profile) {
    throw calendarError('RULE_PROFILE_INVALID', `不支持的规则组合：${dayBoundary}/${timeBasis}`, {
      dayBoundary,
      timeBasis,
    })
  }
  return profile
}

function sameRuleProfile(left: BaziRuleProfile, right: BaziRuleProfile) {
  return left.id === right.id &&
    left.label === right.label &&
    left.dayBoundary === right.dayBoundary &&
    left.boundaryPolicy === right.boundaryPolicy &&
    left.yearBoundary === right.yearBoundary &&
    left.monthBoundary === right.monthBoundary &&
    left.timeBasis === right.timeBasis
}

export function validateBaziRuleProfile(rule: BaziRuleProfile) {
  const expected = SUPPORTED_BAZI_RULE_PROFILES[rule?.id]
  if (!expected || !sameRuleProfile(rule, expected)) {
    throw calendarError('RULE_PROFILE_INVALID', `不支持或已被修改的规则集：${rule?.id ?? 'unknown'}`, {
      ruleId: rule?.id ?? 'unknown',
    })
  }
  return expected
}
