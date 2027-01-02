import type { Dispatch, SetStateAction } from 'react'
import { downloadTextFileFromBrowser } from '../backend'
import {
  prepareRandomSampler,
  type RandomCandidateFilters,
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
import { hasCompleteLoadedRandomPool } from './generationCandidatePool'
import type { RandomQuotaRule } from './appStateHelpers'
import { LIBRARY_NOT_READY_NOTICE } from './readinessCopy'

type RandomSimulationBackend = {
  clearRandomStats: ReturnType<typeof useGenerationBackend>['clearRandomStats']
  loadItemsForGroups: ReturnType<typeof useMaterialBackend>['loadItemsForGroups']
  loadRandomStats: ReturnType<typeof useGenerationBackend>['loadRandomStats']
  loadRandomItemStats: ReturnType<typeof useGenerationBackend>['loadRandomItemStats']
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
    randomBaseFilters: RandomCandidateFilters
    randomQuotaRules: RandomQuotaRule[]
    recentHistoryExcludeCount: number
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

// 同一工作区的 React setter 身份稳定，阻止状态尚未重绘时重复启动模拟。
const runningSimulations = new WeakSet<UseRandomSimulationOptions['setters']['setRandomSimulationRunning']>()

/** 固定当前筛选及公平状态做单抽概率检查；不推进历史，不把结果解释为多轮生成。 */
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
    randomBaseFilters,
    randomQuotaRules,
    recentHistoryExcludeCount,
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
    const groupId = generationSourceScope?.kind === 'group' ? generationSourceScope.groupId : selectedGroupId
    if (statusOk && groupId !== null) return backend.loadItemsForGroups([groupId])
    // 搜索页或未加载完的列表不能冒充完整候选池，否则模拟会给出错误概率。
    if (!hasCompleteLoadedRandomPool(data, groupId, enabledItems)) throw new Error('无法确认完整模拟候选池，请恢复服务后重试')
    return enabledItems
  }

  async function runRandomSimulation(iterations: number) {
    if (randomSimulationRunning || runningSimulations.has(setRandomSimulationRunning)) return
    runningSimulations.add(setRandomSimulationRunning)
    setRandomSimulationRunning(true)
    setRandomSimulationRows([])
    try {
      if (randomQuotaRules.length) throw new Error('单抽概率模拟暂不支持配额，请清空配额后重试')
      if (recentHistoryExcludeCount > 0) throw new Error('单抽概率模拟暂不支持最近 N 次历史排除，请关闭该条件后重试')
      if (randomFairnessRule.enabled && !statusOk) throw new Error('无法确认完整公平状态，请恢复服务后重试模拟')
      const requestedIterations = Math.max(1, Math.floor(Number(iterations) || 1))
      const effectiveIterations = Math.min(requestedIterations, RANDOM_SIMULATION_MAX_ITERATIONS)
      const sourceItems = await loadRandomSimulationItems()
      const selection = generationSourceScope?.itemSelection
      const filters = { ...randomBaseFilters }
      if (selection?.mode === 'selected') {
        const availableIds = new Set(sourceItems.filter((item) => item.enabled).map((item) => item.id))
        if (!selection.itemIds.length || selection.itemIds.some((id) => !availableIds.has(id))) throw new Error('已选素材不再全部属于当前候选池，请重新选择')
        const selectedIds = new Set(selection.itemIds)
        filters.itemIds = filters.itemIds == null ? selection.itemIds : filters.itemIds.filter((id) => selectedIds.has(id))
      }
      const candidates = materialRandomCandidates(sourceItems, filters.customFields?.length ? data?.groups : undefined, filters.customFields)
      const seed = randomSeed.trim()
      const runSeed = seed || `simulation:${Date.now()}`
      const rule: RandomSelectionRule = {
        count: 1,
        allowRepeat,
        filters,
        seed: seed || undefined,
        weightMode: generationWeightMode,
        groupRatios: generationSourceScope?.kind === 'custom' ? groupRatios : undefined,
        excludePrevious: excludePreviousResult,
        excludeScope: randomExcludeScope,
        fairness: randomFairnessRule,
      }
      // 中文注释：公平计算读取整个候选集的窄统计，不能使用仅供展示的前一千行。
      const statsByItemId = statusOk && randomFairnessRule.enabled
        ? await backend.loadRandomItemStats(sourceItems.map((item) => item.id))
        : Object.fromEntries(randomStatsRows.map((row) => [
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
      const sampler = prepareRandomSampler(rule, candidates, previousRandomState, candidates.length)
      const hits = new Map<string, { itemId: number | string; value: string; hits: number; expectedRate: number }>()
      // 先纳入完整有效池，零命中项也属于本次实验，不能从偏差统计中消失。
      for (const entry of sampler.inspectDistribution()) {
        const id = String(entry.id)
        const current = hits.get(id)
        if (current) current.expectedRate += entry.expectedRate
        else hits.set(id, { itemId: entry.id, value: entry.value, hits: 0, expectedRate: entry.expectedRate })
      }
      for (let index = 0; index < effectiveIterations; index += 1) {
        if (index > 0 && index % RANDOM_SIMULATION_BATCH_SIZE === 0) await yieldToMainThread()
        const selections = sampler.sample(`${runSeed}:simulation:${index}`)
        selections.forEach((selection) => {
          const id = String(selection.id)
          const current = hits.get(id)
          if (!current) throw new Error('模拟结果不属于固定候选池，请重新运行')
          current.hits += 1
        })
      }
      const totalHits = [...hits.values()].reduce((sum, row) => sum + row.hits, 0) || 1
      const rows = [...hits.values()]
        .map((row) => {
          const rate = row.hits / totalHits
          return { ...row, rate, deviation: Math.abs(rate - row.expectedRate) }
        })
        .sort((left, right) => right.deviation - left.deviation || right.hits - left.hits)
      setRandomSimulationRows(rows)
      const cappedText = requestedIterations > effectiveIterations
        ? `（已按性能上限限制为 ${effectiveIterations.toLocaleString()} 次）`
        : ''
      setNotice(`已完成 ${effectiveIterations.toLocaleString()} 次单抽概率模拟${cappedText}（保持当前状态，不推进历史）${seed ? '' : `（复现种子：${runSeed}）`}`)
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      runningSimulations.delete(setRandomSimulationRunning)
      setRandomSimulationRunning(false)
    }
  }

  return { exportRandomStats, requestClearRandomStats, runRandomSimulation }
}
