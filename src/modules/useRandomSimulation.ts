import type { Dispatch, SetStateAction } from 'react'
import { downloadTextFileFromBrowser } from '../backend'
import {
  generateRandomSelection,
  inspectRandomSelectionPool,
  type RandomExcludeScope,
  type RandomFairnessRule,
  type RandomSelectionRule,
  type RandomWeightMode,
} from '../randomEngine'
import {
  dateStamp,
  errorMessage,
  materialRandomCandidates,
  type AppData,
  type ConfirmAction,
  type MaterialGroup,
  type MaterialItem,
  type RandomSimulationRow,
  type RandomStatsRow,
} from './appSupport'
import type {
  useFileBackend,
  useGenerationBackend,
  useMaterialBackend,
  useSmartViewBackend,
} from './backendHooks'
import {
  RANDOM_SIMULATION_BATCH_SIZE,
  RANDOM_SIMULATION_MAX_ITERATIONS,
} from './appRuntimeConstants'
import { randomStatsCsv } from './useAppDataResourceSync'
import { yieldToMainThread } from './appRuntime'
import type { GenerationSourceScope } from './generationSource'
import { LIBRARY_NOT_READY_NOTICE } from './readinessCopy'

type RandomSimulationBackend = {
  clearRandomStats: ReturnType<typeof useGenerationBackend>['clearRandomStats']
  loadItemsForGroups: ReturnType<typeof useMaterialBackend>['loadItemsForGroups']
  loadRandomStats: ReturnType<typeof useGenerationBackend>['loadRandomStats']
  loadSmartViewItems: ReturnType<typeof useSmartViewBackend>['loadSmartViewItems']
  exportTextFile: ReturnType<typeof useFileBackend>['exportTextFile']
}

type UseRandomSimulationOptions = {
  applyRandomStats: (rows: RandomStatsRow[]) => unknown
  backend: RandomSimulationBackend
  requestConfirm: (action: ConfirmAction) => Promise<boolean>
  runAction: (action: () => Promise<void>) => Promise<boolean>
  setNotice: (message: string) => void
  setters: {
    setRandomSimulationRows: Dispatch<SetStateAction<RandomSimulationRow[]>>
    setRandomSimulationRunning: Dispatch<SetStateAction<boolean>>
  }
  state: {
    activeMixedGroupIds: number[]
    allowRepeat: boolean
    browserMode: boolean
    data: AppData | null
    enabledItems: MaterialItem[]
    excludePreviousResult: boolean
    generationSourceScope: GenerationSourceScope | null
    generationWeightMode: RandomWeightMode
    groupRatios: Record<number, number>
    lastGeneratedItemIds: Set<number>
    lastGeneratedUniqueKeys: Set<string>
    randomExcludeScope: RandomExcludeScope
    randomFairnessRule: RandomFairnessRule
    randomSeed: string
    randomSimulationRunning: boolean
    randomStatsRows: RandomStatsRow[]
    selectedGroup: MaterialGroup | null
    selectedGroupId: number | null
    statusOk: boolean
    useMixedGroups: boolean
  }
}

/** 导出/清理随机统计，并在分批让出主线程的前提下运行命中率模拟。 */
export function useRandomSimulation({
  applyRandomStats,
  backend,
  requestConfirm,
  runAction,
  setNotice,
  setters,
  state,
}: UseRandomSimulationOptions) {
  const { setRandomSimulationRows, setRandomSimulationRunning } = setters
  const {
    activeMixedGroupIds,
    allowRepeat,
    browserMode,
    data,
    enabledItems,
    excludePreviousResult,
    generationSourceScope,
    generationWeightMode,
    groupRatios,
    lastGeneratedItemIds,
    lastGeneratedUniqueKeys,
    randomExcludeScope,
    randomFairnessRule,
    randomSeed,
    randomSimulationRunning,
    randomStatsRows,
    selectedGroup,
    selectedGroupId,
    statusOk,
    useMixedGroups,
  } = state

  async function exportRandomStats() {
    if (!randomStatsRows.length) {
      setNotice('没有可导出的随机统计')
      return
    }
    const fileName = `random-stats-${selectedGroupId ?? 'all'}-${dateStamp()}.csv`
    const content = randomStatsCsv(randomStatsRows)
    if (browserMode) {
      const exportedName = downloadTextFileFromBrowser(fileName, content)
      setNotice(`已下载：${exportedName}`)
      return
    }
    await runAction(async () => {
      const exportedPath = await backend.exportTextFile(fileName, content)
      if (exportedPath) setNotice(`已导出：${exportedPath}`)
    })
  }

  function requestClearRandomStats(scope: 'current' | 'all') {
    if (scope === 'current' && selectedGroupId === null) {
      setNotice('请先选择素材库')
      return
    }
    void requestConfirm({
      eyebrow: '清空随机统计',
      title: scope === 'current' ? selectedGroup?.name ?? '当前素材库' : '全部素材库',
      description: '确认清空命中次数和未中轮数？素材、历史记录和当前结果不会被删除。',
      confirmText: '确认清空',
      danger: true,
      onConfirm: async () => {
        await runAction(async () => {
          const result = await backend.clearRandomStats(scope === 'current' ? selectedGroupId : undefined)
          const rows = await backend.loadRandomStats(selectedGroupId)
          applyRandomStats(rows)
          setNotice(`${result.message}：${result.deletedCount} 条`)
        })
      },
    })
  }

  async function loadRandomSimulationItems() {
    if (generationSourceScope?.kind === 'smartView') {
      if (!statusOk) throw new Error(LIBRARY_NOT_READY_NOTICE)
      return backend.loadSmartViewItems(generationSourceScope.smartViewId)
    }
    if (useMixedGroups) {
      if (!statusOk) throw new Error(LIBRARY_NOT_READY_NOTICE)
      if (!activeMixedGroupIds.length) throw new Error('请至少设置一个素材库比例')
      return backend.loadItemsForGroups(activeMixedGroupIds)
    }
    if (statusOk && selectedGroupId !== null) return backend.loadItemsForGroups([selectedGroupId])
    return enabledItems
  }

  async function runRandomSimulation(iterations: number) {
    if (randomSimulationRunning) return
    setRandomSimulationRunning(true)
    try {
      const requestedIterations = Math.max(1, Math.floor(Number(iterations) || 1))
      const effectiveIterations = Math.min(requestedIterations, RANDOM_SIMULATION_MAX_ITERATIONS)
      const sourceItems = await loadRandomSimulationItems()
      const candidates = materialRandomCandidates(sourceItems, data?.groups)
      const seed = randomSeed.trim()
      const unseededRunSeed = `simulation:${Date.now()}`
      const rule: RandomSelectionRule = {
        count: 1,
        allowRepeat,
        seed: seed || undefined,
        weightMode: generationWeightMode,
        groupRatios: generationSourceScope?.kind === 'custom' ? groupRatios : undefined,
        excludePrevious: excludePreviousResult,
        excludeScope: randomExcludeScope,
        fairness: randomFairnessRule,
      }
      const statsRows = statusOk
        ? await backend.loadRandomStats(useMixedGroups ? undefined : selectedGroupId).catch(() => randomStatsRows)
        : randomStatsRows
      const statsByItemId = Object.fromEntries(statsRows.map((row) => [
        String(row.itemId),
        {
          hitCount: row.hitCount,
          missRounds: row.missRounds,
          lastHitRound: row.lastHitHistoryId ? row.missRounds : undefined,
          lastHitAt: row.lastHitAt ?? undefined,
        },
      ]))
      const previousRandomState = {
        selectedItemIds: [...lastGeneratedItemIds],
        selectedUniqueKeys: [...lastGeneratedUniqueKeys],
        statsByItemId,
      }
      const inspected = inspectRandomSelectionPool(rule, candidates, previousRandomState, candidates.length)
      const expectedByItemId = new Map<string, number>()
      const expectedSnapshot = rule.allowRepeat ? inspected.poolSnapshot : inspected.selectionPoolSnapshot
      const totalEffectiveWeight = expectedSnapshot.totalEffectiveWeight || 0
      expectedSnapshot.items.forEach((item) => {
        expectedByItemId.set(String(item.id), totalEffectiveWeight > 0 ? item.effectiveWeight / totalEffectiveWeight : 0)
      })
      const hits = new Map<string, { itemId: number | string; value: string; hits: number }>()
      for (let index = 0; index < effectiveIterations; index += 1) {
        if (index > 0 && index % RANDOM_SIMULATION_BATCH_SIZE === 0) await yieldToMainThread()
        const result = generateRandomSelection(
          { ...rule, seed: seed ? `${seed}:simulation:${index}` : `${unseededRunSeed}:${index}` },
          candidates,
          previousRandomState,
        )
        result.selections.forEach((selection) => {
          const id = String(selection.id)
          const current = hits.get(id) ?? { itemId: selection.id, value: selection.value, hits: 0 }
          current.hits += 1
          hits.set(id, current)
        })
      }
      const totalHits = [...hits.values()].reduce((sum, row) => sum + row.hits, 0) || 1
      const rows = [...hits.values()]
        .map((row) => {
          const rate = row.hits / totalHits
          const expectedRate = expectedByItemId.get(String(row.itemId)) ?? 0
          return { ...row, rate, expectedRate, deviation: Math.abs(rate - expectedRate) }
        })
        .sort((left, right) => right.deviation - left.deviation || right.hits - left.hits)
      setRandomSimulationRows(rows)
      const cappedText = requestedIterations > effectiveIterations
        ? `（已按性能上限限制为 ${effectiveIterations.toLocaleString()} 次）`
        : ''
      setNotice(`已完成 ${effectiveIterations.toLocaleString()} 次随机模拟${cappedText}`)
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setRandomSimulationRunning(false)
    }
  }

  return { exportRandomStats, requestClearRandomStats, runRandomSimulation }
}
