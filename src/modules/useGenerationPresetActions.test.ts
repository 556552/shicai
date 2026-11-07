import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { GenerationRuleSnapshot } from './appSupport'
import { useGenerationPresetActions } from './useGenerationPresetActions'
import { useHistoryActions } from './useHistoryActions'

const scope = { kind: 'group', groupId: 1, categoryId: null } as const
const snapshot: GenerationRuleSnapshot = {
  countRequested: 100, allowRepeat: true, includeIndex: true, outputFormat: 'lines', outputTemplate: '{value}',
  groupId: 1, sourceLabel: null, sourceScope: scope, useMixedGroups: false, groupRatios: { 1: 2 }, activeMixedGroupIds: [],
  randomSeed: 'saved-seed', randomWeightMode: 'groupRatio', randomFairnessMode: 'off',
  randomFairnessConfig: { mode: 'off', cooldownRounds: 3, recentPenalty: 0.4, pityAfterMisses: 5, longMissedBoost: 0.3, maxBoost: 4 },
  randomTagFilter: '标签', randomTypeFilter: 'text', randomTagQuotaText: '标签=2', randomTypeQuotaText: 'text=2',
  randomCustomFieldFilterText: '颜色=红色', randomCustomFieldQuotaText: '颜色=红色:2', randomGroupQuotas: { 1: 3 },
  recentHistoryExcludeCount: 5, excludePreviousResult: true, randomExcludeScope: 'both',
}
const preset = { id: 9, name: '完整规则', ...snapshot, createdAt: '', updatedAt: '' }

function fixture(ruleSnapshot = snapshot) {
  const values: Record<string, unknown> = {}
  const setters = new Proxy({}, { get: (_, key) => (value: unknown) => { values[String(key)] = value } })
  const data = { groups: [{ id: 1, name: '当前库', categoryId: null }], categories: [] }
  const notices: string[] = []
  const persistSettings = vi.fn(() => Promise.resolve())
  const changeGenerationSource = vi.fn(() => Promise.resolve(true))
  const savePreset = vi.fn(() => Promise.resolve({ message: '已保存', presetId: 9 }))
  let actions!: ReturnType<typeof useGenerationPresetActions>
  function Harness() {
    const history = useHistoryActions({ setters, state: { data, selectedGroupId: 1 }, persistSettings,
      selectGroup: () => Promise.resolve(true), setNotice: (message: string) => notices.push(message), updateActiveWorkspaceModule: () => undefined,
    } as never)
    actions = useGenerationPresetActions({
      applyData: () => undefined, backend: { savePreset }, applySavedGenerationRule: history.applySavedGenerationRule,
      createRuleSnapshot: () => ruleSnapshot, changeGenerationSource, persistSettings,
      requestConfirm: () => Promise.resolve(true), runAction: async (run: () => Promise<void>) => { await run(); return true },
      setters, setNotice: (message: string) => notices.push(message),
      state: { ...snapshot, generationCount: 100, generationSourceScope: scope, selectedGroupId: 1,
        materialLibraryGroups: data.groups, data, presetName: '完整规则' },
    } as never)
    return null
  }
  renderToString(createElement(Harness))
  return { actions, values, notices, changeGenerationSource, savePreset, persistSettings }
}

it('does not replace a missing preset source or change controls', async () => {
  const f = fixture()
  await f.actions.applyPreset({ ...preset, sourceScope: { ...scope, groupId: 99 } })
  expect(f.changeGenerationSource).not.toHaveBeenCalled()
  expect(f.persistSettings).not.toHaveBeenCalled()
  expect(f.values).toEqual({})
  expect(f.notices[0]).toContain('失效')
})

it('saves all advanced parameters and restores them through the shared history rule path', async () => {
  const f = fixture()
  await f.actions.savePreset()
  const payload = f.savePreset.mock.calls[0] as unknown as [{ ruleSnapshot: GenerationRuleSnapshot }]
  expect(payload[0].ruleSnapshot).toEqual(snapshot)
  await f.actions.applyPreset({ ...preset, ruleSnapshot: snapshot })
  expect(f.values).toMatchObject({
    setGenerationCount: 100, setAllowRepeat: true, setRandomSeed: 'saved-seed', setRandomWeightMode: 'groupRatio',
    setExcludePreviousResult: true, setRandomExcludeScope: 'both', setGroupRatios: { 1: 2 }, setGroupQuotas: { 1: 3 },
    setRandomTagFilter: '标签', setRandomTypeFilter: 'text', setRandomTagQuotaText: '标签=2', setRandomTypeQuotaText: 'text=2',
    setRandomCustomFieldFilterText: '颜色=红色', setRandomCustomFieldQuotaText: '颜色=红色:2', setRecentHistoryExcludeCount: 5,
    setRandomCooldownRounds: 3, setRandomRecentPenalty: 0.4, setRandomPityAfterMisses: 5, setRandomLongMissedBoost: 0.3, setRandomMaxBoost: 4,
    setGenerationSourceScope: scope,
  })
})

it('keeps old presets compatible without inventing a source or clearing advanced rules', async () => {
  const f = fixture()
  await f.actions.applyPreset({ ...preset, sourceScope: undefined })
  expect(f.changeGenerationSource).not.toHaveBeenCalled()
  expect(f.values.setGenerationCount).toBe(100)
  expect(f.values.setAllowRepeat).toBe(true)
  expect(f.values).not.toHaveProperty('setRandomSeed')
})

it('refuses invalid snapshot restore and invalid source save before mutating controls or persistence', async () => {
  const ruleSnapshot = { ...snapshot, sourceScope: { kind: 'custom' as const, groupIds: [1, 99] } }
  const f = fixture(ruleSnapshot)
  await f.actions.applyPreset({ ...preset, ruleSnapshot })
  await f.actions.savePreset()
  expect(f.values).toEqual({})
  expect(f.persistSettings).not.toHaveBeenCalled()
  expect(f.savePreset).not.toHaveBeenCalled()
})