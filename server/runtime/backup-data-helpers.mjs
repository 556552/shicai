import { safeNumber } from '../utils/numbers.mjs'

export const MAX_RANDOM_WEIGHT = 1_000_000

export function normalizedWeight(value) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(Math.min(weight, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

export function remapRuleSnapshotGroupIds(ruleSnapshot, groupIdByBackupKey) {
  if (!ruleSnapshot || typeof ruleSnapshot !== 'object' || Array.isArray(ruleSnapshot)) return null
  const remapGroupId = (id) => groupIdByBackupKey.get(`group-${Number(id)}`) ?? null
  const next = { ...ruleSnapshot }

  if (next.groupId !== null && next.groupId !== undefined) next.groupId = remapGroupId(next.groupId)
  if (Array.isArray(next.activeMixedGroupIds)) {
    next.activeMixedGroupIds = next.activeMixedGroupIds
      .map(remapGroupId)
      .filter((id) => Number.isFinite(id) && id > 0)
  }
  if (next.groupRatios && typeof next.groupRatios === 'object' && !Array.isArray(next.groupRatios)) {
    const remappedRatios = {}
    for (const [oldId, ratio] of Object.entries(next.groupRatios)) {
      const newId = remapGroupId(oldId)
      if (newId) remappedRatios[newId] = normalizedWeight(ratio)
    }
    next.groupRatios = remappedRatios
  }
  return next
}
