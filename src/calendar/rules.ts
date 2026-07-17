import { calendarError } from './errors'
import {
  MIDNIGHT_BAZI_RULE,
  STANDARD_BAZI_RULE,
  type BaziRuleProfile,
  type BaziRuleProfileId,
} from './types'

export const SUPPORTED_BAZI_RULE_PROFILES: Readonly<Record<BaziRuleProfileId, BaziRuleProfile>> = Object.freeze({
  standard_bazi_v1: STANDARD_BAZI_RULE,
  midnight_day_v1: MIDNIGHT_BAZI_RULE,
})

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
