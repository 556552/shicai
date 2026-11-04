import { safeNumber } from '../utils/numbers.mjs'
import { restoreGenerationSourceScope } from './generation-source-backup.mjs'

export const MAX_RANDOM_WEIGHT = 1_000_000

export function normalizedWeight(value) {
  const weight = safeNumber(value) ?? 0
  if (!Number.isFinite(weight) || weight < 0) return 0
  return Math.round(Math.min(weight, MAX_RANDOM_WEIGHT) * 1000) / 1000
}

export function remapRuleSnapshotGroupIds(ruleSnapshot, groupIdByBackupKey, {
  categoryKeyToId = new Map(), smartViewKeyToId = new Map(), itemKeyToId = new Map(),
} = {}) {
  if (!ruleSnapshot || typeof ruleSnapshot !== 'object' || Array.isArray(ruleSnapshot)) return null
  const remapGroupId = (id) => groupIdByBackupKey.get(`group-${Number(id)}`) ?? null
  const next = { ...ruleSnapshot }

  if (next.groupId !== null && next.groupId !== undefined) next.groupId = remapGroupId(next.groupId)
  if (Array.isArray(next.activeMixedGroupIds)) {
    next.activeMixedGroupIds = next.activeMixedGroupIds
      .map(remapGroupId)
      .filter((id) => Number.isFinite(id) && id > 0)
  }
  for (const key of ['groupRatios', 'randomGroupQuotas']) {
    if (!next[key] || typeof next[key] !== 'object' || Array.isArray(next[key])) continue
    const remapped = {}
    for (const [oldId, value] of Object.entries(next[key])) {
      const newId = remapGroupId(oldId)
      if (newId) remapped[newId] = key === 'groupRatios' ? normalizedWeight(value) : value
    }
    next[key] = remapped
  }
  if (next.sourceScope !== undefined) {
    const scope = next.sourceScope
    // 历史旧备份直接保存智能集合 ID；来源恢复复用统一映射，禁止遗留目标库的同号引用。
    const source = scope?.kind === 'smartView' && !scope.smartViewBackupId
      ? { ...scope, smartViewBackupId: `smart-view-${scope.smartViewId}` }
      : scope
    next.sourceScope = restoreGenerationSourceScope(source, categoryKeyToId, groupIdByBackupKey, smartViewKeyToId, itemKeyToId)
  }
  if (next.sourceMeta?.source === 'material-detail-sections') {
    const source = next.sourceMeta
    const key = source.materialBackupId ?? (source.materialId == null ? null : `item-${source.materialId}`)
    next.sourceMeta = { ...source, materialId: itemKeyToId.get(`${key}`) ?? null }
    delete next.sourceMeta.materialBackupId
  }
  return next
}
