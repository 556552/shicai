import { useState } from 'react'
import type { ExtendedOutputFormat } from '../random'
import type { RandomExcludeScope, RandomFairnessMode, RandomWeightMode } from '../randomEngine'
import {
  DEFAULT_GENERATION_COUNT,
  DEFAULT_TEMPLATE,
  DISPLAY_DIAGNOSTICS_KEY,
  readStoredBoolean,
  type LastSave,
  type RandomSimulationRow,
  type RandomStatsRow,
} from './appSupport'
import {
  useAdvancedRandomState,
  useResultDraftState,
} from './appStateHelpers'
import { isMixedGenerationSource, type GenerationSourceScope } from './generationSource'
import type { SmartView } from './smartViews'
import type { MaterialNodeDrawRequest } from './materialHierarchyTypes'
import type { TemporaryMaterial } from './simpleGeneration'

export type GenerationProgress = {
  cancelRequested?: boolean
  current: number
  detail: string
  label: string
  total: number
}

/**
 * 中文注释：聚合生成规则、随机策略和结果草稿状态，让页面只负责业务编排。
 * 返回值按领域分组，避免把状态铺成不可维护的单层接口。
 */
export function useGenerationResultState() {
  const [lastSave, setLastSave] = useState<LastSave | null>(null)
  // 内容生成和逐层抽取共用初始数量，用户输入及复用规则仍可覆盖。
  const [count, setCount] = useState(DEFAULT_GENERATION_COUNT)
  const [progress, setProgress] = useState<GenerationProgress | null>(null)
  const [generationError, setGenerationError] = useState<string | null>(null)
  const [allowRepeat, setAllowRepeat] = useState(true)
  const [includeIndex, setIncludeIndex] = useState(false)
  const [autoDeduplicate, setAutoDeduplicate] = useState(true)
  const [outputFormat, setOutputFormat] = useState<ExtendedOutputFormat>('lines')
  const [outputTemplate, setOutputTemplate] = useState(DEFAULT_TEMPLATE)
  const [sourceScope, setSourceScope] = useState<GenerationSourceScope | null>(null)
  // 临时来源仅保存在当前界面内存中，不进入已持久化的素材库范围协议。
  const [temporaryItems, setTemporaryItems] = useState<TemporaryMaterial[] | null>(null)
  // 节点范围与最终内容来源独立，应用历史或显式切换来源时可退出层级工作台。
  const [hierarchySource, setHierarchySource] = useState<MaterialNodeDrawRequest['source'] | null>(null)
  const [smartViews, setSmartViews] = useState<SmartView[]>([])
  const [groupRatios, setGroupRatios] = useState<Record<number, number>>({})
  const [selectedMixedGroupIds, setSelectedMixedGroupIds] = useState<Set<number>>(() => new Set())
  const advanced = useAdvancedRandomState()
  const [seed, setSeed] = useState('')
  const [weightMode, setWeightMode] = useState<RandomWeightMode>('item')
  const [fairnessMode, setFairnessMode] = useState<RandomFairnessMode>('off')
  const [cooldownRounds, setCooldownRounds] = useState(1)
  const [recentPenalty, setRecentPenalty] = useState(0.5)
  const [pityAfterMisses, setPityAfterMisses] = useState(8)
  const [longMissedBoost, setLongMissedBoost] = useState(0.2)
  const [maxBoost, setMaxBoost] = useState(3)
  const [excludePreviousResult, setExcludePreviousResult] = useState(false)
  const [excludeScope, setExcludeScope] = useState<RandomExcludeScope>('itemId')
  const [statsRows, setStatsRows] = useState<RandomStatsRow[]>([])
  const [statsLoading, setStatsLoading] = useState(false)
  const [simulationRows, setSimulationRows] = useState<RandomSimulationRow[]>([])
  const [simulationRunning, setSimulationRunning] = useState(false)
  const [lastGeneratedItemIds, setLastGeneratedItemIds] = useState<Set<number>>(() => new Set())
  const [lastGeneratedUniqueKeys, setLastGeneratedUniqueKeys] = useState<Set<string>>(() => new Set())
  const draft = useResultDraftState()
  const [fullscreen, setFullscreen] = useState(false)
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set())
  const [displayDiagnosticsVisible, setDisplayDiagnosticsVisible] = useState(() =>
    readStoredBoolean(DISPLAY_DIAGNOSTICS_KEY, false),
  )
  const [intent, setIntent] = useState('decide')
  const [goal, setGoal] = useState('')
  const [intentVisible, setIntentVisible] = useState(false)
  const [activeFeedbackLoopId, setActiveFeedbackLoopId] = useState<string | null>(null)
  const [selectedPresetId, setSelectedPresetId] = useState<number | null>(null)
  const [presetName, setPresetName] = useState('')

  const isSmartViewSource = sourceScope?.kind === 'smartView'
  const useMixedGroups = isMixedGenerationSource(sourceScope)

  return {
    generation: {
      core: {
        allowRepeat,
        autoDeduplicate,
        count,
        error: generationError,
        includeIndex,
        progress,
        setAllowRepeat,
        setAutoDeduplicate,
        setCount,
        setError: setGenerationError,
        setIncludeIndex,
        setProgress,
      },
      feedback: {
        activeFeedbackLoopId,
        goal,
        intent,
        intentVisible,
        setActiveFeedbackLoopId,
        setGoal,
        setIntent,
        setIntentVisible,
      },
      output: {
        format: outputFormat,
        setFormat: setOutputFormat,
        setTemplate: setOutputTemplate,
        template: outputTemplate,
      },
      preset: {
        name: presetName,
        selectedId: selectedPresetId,
        setName: setPresetName,
        setSelectedId: setSelectedPresetId,
      },
      source: {
        groupRatios,
        hierarchySource,
        isSmartView: isSmartViewSource,
        scope: sourceScope,
        temporaryItems,
        selectedMixedGroupIds,
        setGroupRatios,
        setHierarchySource,
        setScope: setSourceScope,
        setTemporaryItems,
        setSelectedMixedGroupIds,
        setSmartViews,
        smartViews,
        usesMixedGroups: useMixedGroups,
      },
    },
    random: {
      advanced,
      diagnostics: {
        setSimulationRows,
        setSimulationRunning,
        setStatsLoading,
        setStatsRows,
        simulationRows,
        simulationRunning,
        statsLoading,
        statsRows,
      },
      exclusion: {
        excludePreviousResult,
        scope: excludeScope,
        setExcludePreviousResult,
        setScope: setExcludeScope,
      },
      policy: {
        cooldownRounds,
        fairnessMode,
        longMissedBoost,
        maxBoost,
        pityAfterMisses,
        recentPenalty,
        seed,
        setCooldownRounds,
        setFairnessMode,
        setLongMissedBoost,
        setMaxBoost,
        setPityAfterMisses,
        setRecentPenalty,
        setSeed,
        setWeightMode,
        weightMode,
      },
      recent: {
        itemIds: lastGeneratedItemIds,
        setItemIds: setLastGeneratedItemIds,
        setUniqueKeys: setLastGeneratedUniqueKeys,
        uniqueKeys: lastGeneratedUniqueKeys,
      },
    },
    result: {
      displayDiagnosticsVisible,
      draft,
      expandedKeys,
      fullscreen,
      setDisplayDiagnosticsVisible,
      setExpandedKeys,
      setFullscreen,
    },
    save: {
      last: lastSave,
      setLast: setLastSave,
    },
  }
}

export type GenerationResultState = ReturnType<typeof useGenerationResultState>