import type { MaterialItemType } from './resultTypes'
import { hasMermaidSignal } from './markdownUtils'

export const DISPLAY_ALGORITHM_VERSION = 'display-v2.2'
export const DISPLAY_CONFIG_VERSION = 4
export const DEFAULT_MARKDOWN_RENDER_CHARS = 30000
export const DEFAULT_MARKDOWN_CODE_HIGHLIGHT_CHARS = 20000
const DISPLAY_REGEX_MAX_PATTERN_CHARS = 240
const DISPLAY_REGEX_MAX_INPUT_CHARS = 12000

export type ResultDisplayMode = 'auto' | 'card' | 'list' | 'table' | 'raw'
export type ResultItemDisplayMode = Exclude<ResultDisplayMode, 'auto'> | 'reader'
export type DisplayLayoutHint = 'compact' | 'balanced' | 'wide' | 'reader' | 'table' | 'media' | 'raw'
export type DisplayRiskFlag =
  | 'duplicate_body'
  | 'title_too_long'
  | 'body_too_long'
  | 'overflow_risk'
  | 'too_narrow'
  | 'low_structure_confidence'
  | 'important_text_clipped'
  | 'mixed_content'
  | 'missing'

export type DisplayPresetId =
  | 'default'
  | 'exam'
  | 'workflow'
  | 'knowledge'
  | 'quote'
  | 'longform'
  | 'media'
  | 'table'
  | 'code'

export type DisplayFieldRole = 'id' | 'title' | 'module' | 'action' | 'object' | 'result' | 'note'
export type DisplayFieldSourceType = 'auto' | 'separator' | 'line' | 'regex' | 'json'
export type DisplayFieldSeparator = 'auto' | 'tab' | 'space' | 'comma' | 'pipe' | 'custom'

export type DisplayFieldSourceConfig = {
  type?: DisplayFieldSourceType
  separator?: DisplayFieldSeparator
  customSeparator?: string
  pattern?: string
}

export type DisplayFieldMapping = {
  index: number
  label: string
  role?: DisplayFieldRole
  sourceKey?: string
  visible?: boolean
  maxLines?: number
}

export type DisplayTemplateConfig = {
  title?: string
  summary?: string
  copy?: string
}

export type DisplayReaderConfig = {
  fontScale?: 'small' | 'standard' | 'large'
  lineHeight?: 'compact' | 'standard' | 'relaxed'
  highlightKeywords?: string[]
  showOutline?: boolean
}

export type DisplayMarkdownConfig = {
  enabled?: boolean
  autoDetect?: boolean
  renderMermaid?: boolean
  maxRenderChars?: number
  highlightCode?: boolean
  showLineNumbers?: boolean
  showCodeHeader?: boolean
  maxHighlightChars?: number
}

export type DisplayFeatureFlags = {
  diagnostics?: boolean
  visualScoring?: boolean
  worker?: boolean
  safeRenderer?: boolean
}

export type MaterialGroupDisplayConfig = {
  version?: number
  presetId?: DisplayPresetId
  defaultMode?: ResultDisplayMode
  preferReaderForLongText?: boolean
  forceRawWhenLowConfidence?: boolean
  actionWords?: string[]
  resultWords?: string[]
  fieldLabels?: string[]
  fieldMappings?: DisplayFieldMapping[]
  fieldSource?: DisplayFieldSourceConfig
  templates?: DisplayTemplateConfig
  reader?: DisplayReaderConfig
  markdown?: DisplayMarkdownConfig
  featureFlags?: DisplayFeatureFlags
  algorithmVariant?: 'stable' | 'next'
}

export type DisplayKind =
  | 'plain'
  | 'structured'
  | 'table'
  | 'longText'
  | 'media'
  | 'mixed'
  | 'code'
  | 'missing'

export type DisplayField = {
  label: string
  value: string
  confidence: number
}

export type DisplayQuality = {
  score: number
  duplicated: boolean
  overflowRisk: boolean
  tooNarrow: boolean
  titleTooLong: boolean
  bodyTooLong: boolean
  lowStructureConfidence: boolean
  importantTextClipped: boolean
  reasons: string[]
  recommendedFallback?: Exclude<ResultDisplayMode, 'auto' | 'card'>
}

export type DisplayRuleHit = {
  id: string
  label: string
  reason: string
  impact: 'classify' | 'extract' | 'mode' | 'layout' | 'fallback' | 'quality'
}

export type DisplayDiagnostics = {
  algorithmVersion: string
  configVersion: number
  presetId: DisplayPresetId
  modeReason: string
  qualityReason: string
  metrics: Pick<TextMetrics, 'charCount' | 'lineCount' | 'tokenCount' | 'cjkRatio' | 'tableLike' | 'codeLike'>
}

export type DisplayItem = {
  id: string
  index: number
  kind: DisplayKind
  preferredMode: ResultItemDisplayMode
  layoutHint: DisplayLayoutHint
  confidence: number
  riskFlags: DisplayRiskFlag[]
  title: string
  subtitle: string
  summary: string
  fields: DisplayField[]
  body: string
  rawText: string
  duplicateBody: boolean
  complexity: number
  quality: DisplayQuality
  rules: DisplayRuleHit[]
  diagnostics: DisplayDiagnostics
}

export type DisplayInput = {
  id: string
  index: number
  title?: string | null
  text?: string | null
  itemType?: MaterialItemType
  assetCount?: number
  missing?: boolean
  config?: MaterialGroupDisplayConfig | null
}

export type DisplayQualitySummary = {
  total: number
  averageScore: number
  lowQualityCount: number
  rawFallbackCount: number
  recommendedMode: Exclude<ResultDisplayMode, 'auto'>
  kindCounts: Partial<Record<DisplayKind, number>>
  modeCounts: Partial<Record<ResultItemDisplayMode, number>>
  riskFlagCounts: Partial<Record<DisplayRiskFlag, number>>
}

export type DisplayAlgorithmComparisonChange = {
  id: string
  index: number
  title: string
  beforeKind: DisplayKind
  afterKind: DisplayKind
  beforeMode: ResultItemDisplayMode
  afterMode: ResultItemDisplayMode
  beforeScore: number
  afterScore: number
  scoreDelta: number
  addedRiskFlags: DisplayRiskFlag[]
  removedRiskFlags: DisplayRiskFlag[]
  reason: string
}

export type DisplayAlgorithmComparison = {
  total: number
  beforeSummary: DisplayQualitySummary
  afterSummary: DisplayQualitySummary
  changedKindCount: number
  changedModeCount: number
  improvedCount: number
  regressedCount: number
  severeRegressionCount: number
  changes: DisplayAlgorithmComparisonChange[]
}

export type DisplayAlgorithmComparisonOptions = {
  beforeConfig?: MaterialGroupDisplayConfig
  afterConfig?: MaterialGroupDisplayConfig
  totalCount?: number
  changeLimit?: number
  regressionThreshold?: number
}

type TextMetrics = {
  normalized: string
  lines: string[]
  charCount: number
  lineCount: number
  tokenCount: number
  tabCount: number
  longSpaceCount: number
  cjkRatio: number
  punctuationRatio: number
  codeLike: boolean
  tableLike: boolean
}

const DEFAULT_ACTION_WORDS = [
  '新增',
  '编辑',
  '修改',
  '删除',
  '查看',
  '查询',
  '上传',
  '下载',
  '导入',
  '导出',
  '管理',
  '生成',
  '配置',
  '维护',
  '审批',
  '登录',
  '注册',
  '记录',
  '统计',
  '引用',
]

const DEFAULT_RESULT_WORDS = ['形成', '生成', '提升', '支撑', '满足', '保证', '完成', '实现', '沉淀']

export const DISPLAY_PRESETS: Array<{
  id: DisplayPresetId
  label: string
  description: string
  config: MaterialGroupDisplayConfig
}> = [
  {
    id: 'default',
    label: '通用自动',
    description: '适合普通文本、图文和混合素材。',
    config: { defaultMode: 'auto' },
  },
  {
    id: 'exam',
    label: '考试题库',
    description: '识别题干、选项、答案和解析，长内容优先阅读。',
    config: {
      defaultMode: 'auto',
      preferReaderForLongText: true,
      fieldLabels: ['编号', '题干', '选项', '答案', '解析'],
      actionWords: ['判断', '选择', '回答', '解析'],
      resultWords: ['答案', '解析', '考点'],
      reader: { lineHeight: 'relaxed', showOutline: true },
    },
  },
  {
    id: 'workflow',
    label: '业务流程',
    description: '适合流程、动作、对象、产物类素材。',
    config: {
      defaultMode: 'auto',
      fieldLabels: ['编号', '模块', '动作', '对象', '结果'],
      actionWords: ['新增', '编辑', '查看', '审批', '流转', '归档', '配置'],
      resultWords: ['形成', '生成', '支撑', '完成', '沉淀'],
    },
  },
  {
    id: 'knowledge',
    label: '知识库',
    description: '适合概念、方法、风险、案例类知识条目。',
    config: {
      defaultMode: 'auto',
      preferReaderForLongText: true,
      fieldLabels: ['编号', '主题', '分类', '要点', '结论'],
      actionWords: ['查询', '引用', '说明', '分类', '总结'],
      resultWords: ['形成', '支撑', '提升', '沉淀'],
    },
  },
  {
    id: 'quote',
    label: '语录短句',
    description: '短句优先紧凑卡片，减少多余字段识别。',
    config: {
      defaultMode: 'card',
      preferReaderForLongText: false,
      fieldLabels: ['语录', '作者', '标签'],
    },
  },
  {
    id: 'longform',
    label: '长文档',
    description: '长文本优先阅读模式，适合段落、文档和讲义。',
    config: {
      defaultMode: 'auto',
      preferReaderForLongText: true,
      reader: { lineHeight: 'relaxed', showOutline: true },
    },
  },
  {
    id: 'media',
    label: '图文素材',
    description: '图文优先卡片，缺图时保留清晰提示。',
    config: {
      defaultMode: 'card',
      preferReaderForLongText: true,
    },
  },
  {
    id: 'table',
    label: '表格字段',
    description: '空格、制表符、CSV 类内容优先表格展示。',
    config: {
      defaultMode: 'table',
      fieldLabels: ['编号', '名称', '分类', '动作', '结果'],
    },
  },
  {
    id: 'code',
    label: '代码日志',
    description: '代码、JSON、SQL、日志优先原文展示。',
    config: {
      defaultMode: 'raw',
      forceRawWhenLowConfidence: true,
    },
  },
]

// 中文注释：是什么：buildDisplayItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildDisplayItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function buildDisplayItem(input: DisplayInput): DisplayItem {
  const source = input && typeof input === 'object' ? input : {} as DisplayInput
  if (source.missing) {
    return buildMissingItem(source)
  }

  const rawText = normalizeLineBreaks(source.text)
  const title = normalizeInline(source.title)
  const config = normalizeDisplayConfig(source.config)
  const metrics = analyzeText(rawText)
  const assetCount = normalizeCount(source.assetCount, 0)
  const kind = classifyDisplayKind(metrics, source.itemType, assetCount, config)
  const fields = extractDisplayFields(rawText, kind, config)
  const bestTitle = displayTitle(title, rawText, kind, fields, config, source.itemType, assetCount)
  const duplicateBody = isDuplicateBody(bestTitle, rawText, kind)
  const body = displayBody(rawText, bestTitle, kind, duplicateBody)
  const subtitle = displaySubtitle(kind, metrics, assetCount)
  const summary = displaySummary(rawText, kind, fields, body, config)
  const complexity = displayComplexity(kind, metrics, fields.length, assetCount)
  const scoredQuality = scoreDisplayQuality({
    title: bestTitle,
    body,
    rawText,
    kind,
    fields,
    duplicateBody,
    complexity,
  })
  const quality = config.featureFlags.visualScoring ? scoredQuality : neutralDisplayQuality(scoredQuality)
  const confidence = displayConfidence(kind, fields, quality)
  const riskFlags = displayRiskFlags(kind, quality, duplicateBody, assetCount)
  const preferredMode = choosePreferredMode(kind, quality, metrics, fields, config)
  const layoutHint = chooseLayoutHint(kind, preferredMode, quality, metrics, assetCount)
  const rules = displayRuleHits(kind, preferredMode, layoutHint, quality, metrics, fields, duplicateBody, config)
  const diagnostics = displayDiagnostics(kind, preferredMode, quality, metrics, config, rules)

  return {
    id: safeText(source.id) || 'display-item',
    index: normalizeCount(source.index, 0),
    kind,
    preferredMode,
    layoutHint,
    confidence,
    riskFlags,
    title: bestTitle,
    subtitle,
    summary,
    fields,
    body,
    rawText,
    duplicateBody,
    complexity,
    quality,
    rules,
    diagnostics,
  }
}

// 中文注释：是什么：buildPendingDisplayItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildPendingDisplayItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function buildPendingDisplayItem(input: DisplayInput): DisplayItem {
  const source = input && typeof input === 'object' ? input : {} as DisplayInput
  const rawText = normalizeLineBreaks(source.text).trim()
  const title = normalizeInline(source.title) || clampText(firstMeaningfulLine(rawText) || '正在排版', 80)
  const quality: DisplayQuality = {
    score: 70,
    duplicated: false,
    overflowRisk: rawText.length > 420,
    tooNarrow: false,
    titleTooLong: title.length > 90,
    bodyTooLong: rawText.length > 260,
    lowStructureConfidence: false,
    importantTextClipped: false,
    reasons: ['worker_pending'],
    recommendedFallback: rawText.length > 260 ? 'raw' : undefined,
  }

  return {
    id: safeText(source.id) || 'display-item',
    index: normalizeCount(source.index, 0),
    kind: source.missing ? 'missing' : 'plain',
    preferredMode: rawText.length > 260 ? 'raw' : 'list',
    layoutHint: rawText.length > 260 ? 'raw' : 'balanced',
    confidence: 0.45,
    riskFlags: rawText.length > 420 ? ['overflow_risk'] : [],
    title,
    subtitle: '异步排版中',
    summary: clampText(firstMeaningfulLine(rawText), 140),
    fields: [],
    body: '',
    rawText,
    duplicateBody: false,
    complexity: 1,
    quality,
    rules: [{
      id: 'worker-pending',
      label: '异步排版',
      reason: '展示算法正在 Web Worker 中分批计算，先使用轻量占位保证页面可交互。',
      impact: 'fallback',
    }],
    diagnostics: {
      algorithmVersion: DISPLAY_ALGORITHM_VERSION,
      configVersion: DISPLAY_CONFIG_VERSION,
      presetId: 'default',
      modeReason: 'worker pending',
      qualityReason: 'worker_pending',
      metrics: {
        charCount: rawText.length,
        lineCount: rawText ? normalizeLineBreaks(rawText).split('\n').length : 0,
        tokenCount: rawText ? rawText.split(/\s+/).filter(Boolean).length : 0,
        cjkRatio: 0,
        tableLike: false,
        codeLike: false,
      },
    },
  }
}

// 中文注释：是什么：resolveResultDisplayMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 resolveResultDisplayMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function resolveResultDisplayMode(
  requestedMode: ResultDisplayMode,
  items: DisplayItem[],
  totalCount?: number,
): Exclude<ResultDisplayMode, 'auto'> {
  const sourceItems = normalizeDisplayItems(items)
  const safeTotalCount = normalizeCount(totalCount, sourceItems.length)
  const mode = isResultDisplayMode(requestedMode) ? requestedMode : 'auto'
  if (mode !== 'auto') return mode
  if (!sourceItems.length) return 'card'

  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const lowQualityCount = sourceItems.filter((item) => item.quality.score < 60).length
  if (lowQualityCount >= Math.max(3, sourceItems.length * 0.35)) return 'raw'
  if (safeTotalCount >= 1000) return 'list'
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (sourceItems.some((item) => item.kind === 'table')) return 'table'
  // 中文注释：是什么：every 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 every 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (safeTotalCount >= 120 && sourceItems.every((item) => item.kind === 'plain')) return 'list'
  return 'card'
}

// 中文注释：是什么：summarizeDisplayQuality 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 summarizeDisplayQuality 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function summarizeDisplayQuality(items: DisplayItem[], totalCount?: number): DisplayQualitySummary {
  const sourceItems = normalizeDisplayItems(items)
  const safeTotalCount = normalizeCount(totalCount, sourceItems.length)
  const kindCounts: Partial<Record<DisplayKind, number>> = {}
  const modeCounts: Partial<Record<ResultItemDisplayMode, number>> = {}
  const riskFlagCounts: Partial<Record<DisplayRiskFlag, number>> = {}
  let scoreTotal = 0
  let lowQualityCount = 0
  let rawFallbackCount = 0

  for (const item of sourceItems) {
    scoreTotal += item.quality.score
    if (item.quality.score < 75) lowQualityCount += 1
    if (item.quality.recommendedFallback === 'raw' || item.preferredMode === 'raw') rawFallbackCount += 1
    incrementDisplayCount(kindCounts, item.kind)
    incrementDisplayCount(modeCounts, item.preferredMode)
    for (const flag of item.riskFlags) {
      incrementDisplayCount(riskFlagCounts, flag)
    }
  }

  return {
    total: safeTotalCount,
    averageScore: sourceItems.length ? Math.round(scoreTotal / sourceItems.length) : 100,
    lowQualityCount,
    rawFallbackCount,
    recommendedMode: resolveResultDisplayMode('auto', sourceItems, safeTotalCount),
    kindCounts,
    modeCounts,
    riskFlagCounts,
  }
}

// 中文注释：是什么：incrementDisplayCount 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 incrementDisplayCount 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function incrementDisplayCount<T extends string>(counts: Partial<Record<T, number>>, key: T) {
  counts[key] = (counts[key] ?? 0) + 1
}

// 中文注释：是什么：normalizeDisplayItems 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDisplayItems 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeDisplayItems(items: unknown): DisplayItem[] {
  if (!Array.isArray(items)) return []
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return items.filter((item): item is DisplayItem => {
    if (!item || typeof item !== 'object') return false
    const source = item as Partial<DisplayItem>
    const score = (source.quality as Partial<DisplayQuality> | undefined)?.score
    return isDisplayKind(source.kind) &&
      isResultItemDisplayMode(source.preferredMode) &&
      Array.isArray(source.riskFlags) &&
      typeof score === 'number' &&
      Number.isFinite(score)
  })
}

// 中文注释：是什么：compareDisplayAlgorithms 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 compareDisplayAlgorithms 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function compareDisplayAlgorithms(
  inputs: DisplayInput[],
  options: DisplayAlgorithmComparisonOptions = {},
): DisplayAlgorithmComparison {
  const sourceInputs = Array.isArray(inputs) ? inputs : []
  const safeOptions = options && typeof options === 'object' ? options : {}
  const totalCount = normalizeCount(safeOptions.totalCount, sourceInputs.length)
  const beforeConfig = { algorithmVariant: 'stable' as const, ...safeOptions.beforeConfig }
  const afterConfig = { algorithmVariant: 'next' as const, ...safeOptions.afterConfig }
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const beforeItems = sourceInputs.map((input) => buildDisplayItem(withDisplayConfigOverrides(input, beforeConfig)))
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const afterItems = sourceInputs.map((input) => buildDisplayItem(withDisplayConfigOverrides(input, afterConfig)))
  const regressionThreshold = Math.max(0, safeNumber(safeOptions.regressionThreshold) ?? 8)
  const changes: DisplayAlgorithmComparisonChange[] = []
  let changedKindCount = 0
  let changedModeCount = 0
  let improvedCount = 0
  let regressedCount = 0
  let severeRegressionCount = 0

  for (let index = 0; index < beforeItems.length; index += 1) {
    const before = beforeItems[index]
    const after = afterItems[index]
    const scoreDelta = after.quality.score - before.quality.score
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const addedRiskFlags = after.riskFlags.filter((flag) => !before.riskFlags.includes(flag))
    // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const removedRiskFlags = before.riskFlags.filter((flag) => !after.riskFlags.includes(flag))
    const kindChanged = before.kind !== after.kind
    const modeChanged = before.preferredMode !== after.preferredMode
    if (kindChanged) changedKindCount += 1
    if (modeChanged) changedModeCount += 1
    if (scoreDelta >= regressionThreshold || removedRiskFlags.length > addedRiskFlags.length) improvedCount += 1
    if (scoreDelta <= -regressionThreshold || addedRiskFlags.length > removedRiskFlags.length) regressedCount += 1
    if (scoreDelta <= -20 || (before.quality.score >= 75 && after.quality.score < 60)) severeRegressionCount += 1

    if (kindChanged || modeChanged || Math.abs(scoreDelta) >= regressionThreshold || addedRiskFlags.length || removedRiskFlags.length) {
      changes.push({
        id: after.id,
        index: after.index,
        title: after.title,
        beforeKind: before.kind,
        afterKind: after.kind,
        beforeMode: before.preferredMode,
        afterMode: after.preferredMode,
        beforeScore: before.quality.score,
        afterScore: after.quality.score,
        scoreDelta,
        addedRiskFlags,
        removedRiskFlags,
        reason: displayComparisonReason(before, after, scoreDelta, addedRiskFlags, removedRiskFlags),
      })
    }
  }

  return {
    total: sourceInputs.length,
    beforeSummary: summarizeDisplayQuality(beforeItems, totalCount),
    afterSummary: summarizeDisplayQuality(afterItems, totalCount),
    changedKindCount,
    changedModeCount,
    improvedCount,
    regressedCount,
    severeRegressionCount,
    changes: changes.slice(0, normalizeCount(safeOptions.changeLimit, 80)),
  }
}

// 中文注释：是什么：withDisplayConfigOverrides 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 withDisplayConfigOverrides 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function withDisplayConfigOverrides(input: DisplayInput, overrides: MaterialGroupDisplayConfig): DisplayInput {
  const source = input && typeof input === 'object' ? input : {} as DisplayInput
  return {
    ...source,
    config: mergeDisplayConfig(source.config, overrides),
  }
}

// 中文注释：是什么：mergeDisplayConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeDisplayConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mergeDisplayConfig(
  source: MaterialGroupDisplayConfig | null | undefined,
  overrides: MaterialGroupDisplayConfig,
): MaterialGroupDisplayConfig {
  return {
    ...(source ?? {}),
    ...overrides,
    fieldSource: { ...(source?.fieldSource ?? {}), ...(overrides.fieldSource ?? {}) },
    templates: { ...(source?.templates ?? {}), ...(overrides.templates ?? {}) },
    reader: { ...(source?.reader ?? {}), ...(overrides.reader ?? {}) },
    markdown: { ...(source?.markdown ?? {}), ...(overrides.markdown ?? {}) },
    featureFlags: { ...(source?.featureFlags ?? {}), ...(overrides.featureFlags ?? {}) },
  }
}

// 中文注释：是什么：displayComparisonReason 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayComparisonReason 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayComparisonReason(
  before: DisplayItem,
  after: DisplayItem,
  scoreDelta: number,
  addedRiskFlags: DisplayRiskFlag[],
  removedRiskFlags: DisplayRiskFlag[],
) {
  const reasons: string[] = []
  if (before.kind !== after.kind) reasons.push(`kind ${before.kind} -> ${after.kind}`)
  if (before.preferredMode !== after.preferredMode) reasons.push(`mode ${before.preferredMode} -> ${after.preferredMode}`)
  if (scoreDelta) reasons.push(`score ${scoreDelta > 0 ? '+' : ''}${scoreDelta}`)
  if (addedRiskFlags.length) reasons.push(`risk +${addedRiskFlags.join('/')}`)
  if (removedRiskFlags.length) reasons.push(`risk -${removedRiskFlags.join('/')}`)
  return reasons.join(', ') || 'unchanged'
}

// 中文注释：是什么：visibleRawText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 visibleRawText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function visibleRawText(item: DisplayItem) {
  return item.rawText || item.title || item.summary
}

// 中文注释：是什么：shouldRenderMarkdownDisplay 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 shouldRenderMarkdownDisplay 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function shouldRenderMarkdownDisplay(
  text: string,
  kind: DisplayKind,
  config?: DisplayMarkdownConfig | null,
) {
  const markdown = normalizeMarkdownConfig(config)
  const normalized = normalizeLineBreaks(text).trim()
  if (!markdown.enabled || !normalized) return false
  if (normalized.length > markdown.maxRenderChars) return false
  if (markdown.renderMermaid && hasMermaidSignal(normalized)) return true
  if (!markdown.autoDetect) return false
  return hasMarkdownSignal(normalized) || (kind === 'code' && hasFencedCodeBlock(normalized))
}

// 中文注释：是什么：displayCopyText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayCopyText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function displayCopyText(item: DisplayItem, config?: MaterialGroupDisplayConfig | null) {
  const normalizedConfig = normalizeDisplayConfig(config)
  const templated = renderDisplayTemplate(normalizedConfig.templates.copy, {
    index: `${item.index + 1}`,
    title: item.title,
    rawText: item.rawText,
    fields: item.fields,
    kind: item.kind,
  })
  if (templated) return templated
  if (item.fields.length) {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return item.fields.map((field) => `${field.label}: ${field.value}`).join('\n')
  }
  return visibleRawText(item)
}

// 中文注释：是什么：displayModeLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayModeLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function displayModeLabel(mode: ResultDisplayMode) {
  if (mode === 'auto') return '自动'
  if (mode === 'card') return '卡片'
  if (mode === 'list') return '清单'
  if (mode === 'table') return '表格'
  return '原文'
}

// 中文注释：是什么：normalizeDisplayConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeDisplayConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeDisplayConfig(
  config: MaterialGroupDisplayConfig | null | undefined = {},
): Required<MaterialGroupDisplayConfig> {
  const source: Partial<MaterialGroupDisplayConfig> = isDisplayRecord(config) ? config : {}
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const preset = DISPLAY_PRESETS.find((item) => item.id === source.presetId)?.config ?? DISPLAY_PRESETS[0].config
  const fieldLabels = normalizeConfigStringList(source.fieldLabels ?? preset.fieldLabels, 12)
  const fieldMappings = normalizeFieldMappings(source.fieldMappings ?? preset.fieldMappings)
  const fieldSource = normalizeFieldSource(source.fieldSource ?? preset.fieldSource)
  const reader = normalizeReaderConfig(source.reader ?? preset.reader)
  const markdown = normalizeMarkdownConfig(source.markdown ?? preset.markdown)
  const templates = normalizeTemplateConfig(source.templates ?? preset.templates)
  const featureFlags = normalizeFeatureFlags(source.featureFlags ?? preset.featureFlags)
  const defaultModeSource = source.defaultMode ?? preset.defaultMode

  return {
    version: DISPLAY_CONFIG_VERSION,
    presetId: isDisplayPresetId(source.presetId) ? source.presetId : 'default',
    defaultMode: isResultDisplayMode(defaultModeSource) ? defaultModeSource : 'auto',
    preferReaderForLongText: source.preferReaderForLongText ?? preset.preferReaderForLongText ?? true,
    forceRawWhenLowConfidence: source.forceRawWhenLowConfidence ?? preset.forceRawWhenLowConfidence ?? false,
    actionWords: normalizeWordList(source.actionWords ?? preset.actionWords, DEFAULT_ACTION_WORDS),
    resultWords: normalizeWordList(source.resultWords ?? preset.resultWords, DEFAULT_RESULT_WORDS),
    fieldLabels,
    fieldMappings,
    fieldSource,
    templates,
    reader,
    markdown,
    featureFlags,
    algorithmVariant: source.algorithmVariant === 'next' ? 'next' : 'stable',
  }
}

// 中文注释：是什么：isResultDisplayMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isResultDisplayMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isResultDisplayMode(value: unknown): value is ResultDisplayMode {
  return value === 'auto' || value === 'card' || value === 'list' || value === 'table' || value === 'raw'
}

// 中文注释：是什么：isResultItemDisplayMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isResultItemDisplayMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isResultItemDisplayMode(value: unknown): value is ResultItemDisplayMode {
  return value === 'reader' || (isResultDisplayMode(value) && value !== 'auto')
}

// 中文注释：是什么：isDisplayKind 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isDisplayKind 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isDisplayKind(value: unknown): value is DisplayKind {
  return value === 'plain' ||
    value === 'structured' ||
    value === 'table' ||
    value === 'longText' ||
    value === 'media' ||
    value === 'mixed' ||
    value === 'code' ||
    value === 'missing'
}

// 中文注释：是什么：isDisplayPresetId 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isDisplayPresetId 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isDisplayPresetId(value: unknown): value is DisplayPresetId {
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return DISPLAY_PRESETS.some((preset) => preset.id === value)
}

// 中文注释：是什么：normalizeWordList 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeWordList 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeWordList(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) return fallback
  const words = value
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((word) => normalizeConfigText(word))
    .filter(Boolean)
    .slice(0, 80)
  return words.length ? words : fallback
}

// 中文注释：是什么：normalizeConfigStringList 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeConfigStringList 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeConfigStringList(value: unknown, limit: number) {
  if (!Array.isArray(value)) return []
  return value
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    .map((item) => normalizeConfigText(item))
    .filter(Boolean)
    .slice(0, limit)
}

// 中文注释：是什么：normalizeFieldMappings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldMappings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldMappings(value: unknown): DisplayFieldMapping[] {
  if (!Array.isArray(value)) return []
  const mappings: DisplayFieldMapping[] = []
  for (const item of value) {
    const source = item && typeof item === 'object' ? item as Partial<DisplayFieldMapping> : {}
    const index = safeNumber(source.index)
    const label = normalizeConfigText(source.label)
    if (typeof index !== 'number') continue
    if (!Number.isInteger(index) || index < 0 || index > 63 || !label) continue
    mappings.push({
      index,
      label,
      role: normalizeFieldRole(source.role),
      sourceKey: normalizeConfigText(source.sourceKey) || undefined,
      visible: source.visible !== false,
      maxLines: normalizeFieldMaxLines(source.maxLines),
    })
    if (mappings.length >= 24) break
  }
  return mappings
}

// 中文注释：是什么：normalizeFieldSource 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldSource 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldSource(value: unknown): DisplayFieldSourceConfig {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<DisplayFieldSourceConfig>
    : {}
  const type = source.type === 'separator' ||
    source.type === 'line' ||
    source.type === 'regex' ||
    source.type === 'json'
    ? source.type
    : 'auto'
  const separator = source.separator === 'tab' ||
    source.separator === 'space' ||
    source.separator === 'comma' ||
    source.separator === 'pipe' ||
    source.separator === 'custom'
    ? source.separator
    : 'auto'
  return {
    type,
    separator,
    customSeparator: normalizeConfigText(source.customSeparator).slice(0, 12),
    pattern: normalizeConfigText(source.pattern).slice(0, DISPLAY_REGEX_MAX_PATTERN_CHARS),
  }
}

// 中文注释：是什么：normalizeFieldMaxLines 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldMaxLines 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldMaxLines(value: unknown) {
  const lines = safeNumber(value)
  if (typeof lines !== 'number') return undefined
  return Number.isInteger(lines) && lines > 0 && lines <= 12 ? lines : undefined
}

// 中文注释：是什么：safeNumber 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeNumber 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : undefined
  } catch {
    return undefined
  }
}

// 中文注释：是什么：normalizeCount 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeCount 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeCount(value: unknown, fallback: number) {
  return Math.max(0, Math.floor(safeNumber(value) ?? fallback))
}

// 中文注释：是什么：normalizeFieldRole 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFieldRole 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFieldRole(value: unknown): DisplayFieldRole | undefined {
  return value === 'id' ||
    value === 'title' ||
    value === 'module' ||
    value === 'action' ||
    value === 'object' ||
    value === 'result' ||
    value === 'note'
    ? value
    : undefined
}

// 中文注释：是什么：normalizeTemplateConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeTemplateConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeTemplateConfig(value: unknown): DisplayTemplateConfig {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<DisplayTemplateConfig>
    : {}
  return {
    title: normalizeTemplateValue(source.title),
    summary: normalizeTemplateValue(source.summary),
    copy: normalizeTemplateValue(source.copy),
  }
}

// 中文注释：是什么：normalizeTemplateValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeTemplateValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeTemplateValue(value: unknown) {
  const text = normalizeConfigText(value)
  return text.length > 240 ? text.slice(0, 240) : text
}

// 中文注释：是什么：normalizeReaderConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeReaderConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeReaderConfig(value: unknown): DisplayReaderConfig {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<DisplayReaderConfig>
    : {}
  return {
    fontScale: source.fontScale === 'small' || source.fontScale === 'large' ? source.fontScale : 'standard',
    lineHeight: source.lineHeight === 'compact' || source.lineHeight === 'relaxed' ? source.lineHeight : 'standard',
    highlightKeywords: normalizeConfigStringList(source.highlightKeywords, 24),
    showOutline: Boolean(source.showOutline),
  }
}

// 中文注释：是什么：normalizeMarkdownConfig 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeMarkdownConfig 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
export function normalizeMarkdownConfig(value: unknown): Required<DisplayMarkdownConfig> {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<DisplayMarkdownConfig>
    : {}
  const maxRenderChars = Math.floor(safeNumber(source.maxRenderChars) ?? DEFAULT_MARKDOWN_RENDER_CHARS)
  const maxHighlightChars = Math.floor(safeNumber(source.maxHighlightChars) ?? DEFAULT_MARKDOWN_CODE_HIGHLIGHT_CHARS)
  return {
    enabled: source.enabled !== false,
    autoDetect: source.autoDetect !== false,
    renderMermaid: source.renderMermaid !== false,
    maxRenderChars: Math.max(1000, Math.min(100000, maxRenderChars)),
    highlightCode: source.highlightCode !== false,
    showLineNumbers: source.showLineNumbers !== false,
    showCodeHeader: source.showCodeHeader !== false,
    maxHighlightChars: Math.max(500, Math.min(100000, maxHighlightChars)),
  }
}

// 中文注释：是什么：normalizeFeatureFlags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeFeatureFlags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeFeatureFlags(value: unknown): DisplayFeatureFlags {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<DisplayFeatureFlags>
    : {}
  return {
    diagnostics: Boolean(source.diagnostics),
    visualScoring: source.visualScoring !== false,
    worker: source.worker !== false,
    safeRenderer: source.safeRenderer !== false,
  }
}

// 中文注释：是什么：buildMissingItem 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 buildMissingItem 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function buildMissingItem(input: DisplayInput): DisplayItem {
  const quality: DisplayQuality = {
    score: 60,
    duplicated: false,
    overflowRisk: false,
    tooNarrow: false,
    titleTooLong: false,
    bodyTooLong: false,
    lowStructureConfidence: false,
    importantTextClipped: false,
    reasons: ['missing'],
    recommendedFallback: 'raw',
  }

  return {
    id: safeText(input.id) || 'display-item',
    index: normalizeCount(input.index, 0),
    kind: 'missing',
    preferredMode: 'raw',
    layoutHint: 'raw',
    confidence: 0,
    riskFlags: ['missing'],
    title: '素材已缺失',
    subtitle: '历史记录中的素材已不存在',
    summary: '',
    fields: [],
    body: '',
    rawText: '',
    duplicateBody: false,
    complexity: 1,
    quality,
    rules: [{
      id: 'missing-material',
      label: '素材缺失',
      reason: '历史记录中的素材已经不存在，强制使用原文兜底。',
      impact: 'fallback',
    }],
    diagnostics: {
      algorithmVersion: DISPLAY_ALGORITHM_VERSION,
      configVersion: DISPLAY_CONFIG_VERSION,
      presetId: 'default',
      modeReason: '素材缺失，原文兜底',
      qualityReason: 'missing',
      metrics: {
        charCount: 0,
        lineCount: 0,
        tokenCount: 0,
        cjkRatio: 0,
        tableLike: false,
        codeLike: false,
      },
    },
  }
}

// 中文注释：是什么：analyzeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 analyzeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function analyzeText(text: string): TextMetrics {
  const normalized = normalizeLineBreaks(text).trim()
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const lines = normalized.split('\n').map((line) => line.trim()).filter(Boolean)
  const charCount = normalized.length
  const tokenCount = normalized ? normalized.split(/\s+/).filter(Boolean).length : 0
  const cjkCount = (normalized.match(/[\u4e00-\u9fa5]/g) ?? []).length
  const punctuationCount = (normalized.match(/[，。；、,.|:：;()[\]{}]/g) ?? []).length
  const tabCount = (normalized.match(/\t/g) ?? []).length
  const longSpaceCount = (normalized.match(/[^\S\r\n]{2,}/g) ?? []).length

  return {
    normalized,
    lines,
    charCount,
    lineCount: lines.length,
    tokenCount,
    tabCount,
    longSpaceCount,
    cjkRatio: charCount ? cjkCount / charCount : 0,
    punctuationRatio: charCount ? punctuationCount / charCount : 0,
    codeLike: isCodeLike(normalized, lines),
    tableLike: isTableLike(normalized, lines, tabCount, longSpaceCount),
  }
}

// 中文注释：是什么：classifyDisplayKind 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 classifyDisplayKind 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function classifyDisplayKind(
  metrics: TextMetrics,
  itemType: MaterialItemType = 'text',
  assetCount = 0,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
): DisplayKind {
  if (itemType === 'image' || itemType === 'gallery') return 'media'
  if (itemType === 'mixed' || assetCount > 0) return metrics.charCount ? 'mixed' : 'media'
  if (!metrics.charCount) return 'plain'
  if (config.fieldSource.type !== 'auto') return config.fieldSource.type === 'separator' ? 'table' : 'structured'
  if (hasMermaidSignal(metrics.normalized) || hasFencedCodeBlock(metrics.normalized)) return 'code'
  if (metrics.codeLike) return 'code'
  if (metrics.tableLike) return 'table'
  if (hasMarkdownSignal(metrics.normalized)) return 'longText'
  if (isQuestionAnswerBlock(metrics.lines)) return 'longText'

  const fields = splitLikelyFields(metrics.normalized, config)
  const keyValueLineCount = metrics.lines.filter(isKeyValueLine).length
  const configuredFieldSignal = config.fieldLabels.length >= 3 && fields.length >= 3
  const hasStrongStructureSignal =
    /^\d+[\s.、-]/.test(metrics.normalized) ||
    keyValueLineCount >= 3 ||
    configuredFieldSignal ||
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    fields.some((field) => config.actionWords.some((word) => field.includes(word))) ||
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    fields.some((field) => config.resultWords.some((word) => field.includes(word)))
  const isLongNarrative =
    metrics.charCount > 650 ||
    (metrics.charCount > 420 && metrics.lineCount >= 3) ||
    (metrics.charCount > 260 && metrics.lineCount > 8)
  if (isLongNarrative) return 'longText'
  if (metrics.charCount > 320 && metrics.lineCount <= 2 && !hasStrongStructureSignal) return 'longText'
  if (
    configuredFieldSignal ||
    (fields.length >= 5 && (hasStrongStructureSignal || metrics.cjkRatio > 0.25)) ||
    (fields.length >= 4 && hasStrongStructureSignal)
  ) {
    return 'structured'
  }

  if (metrics.charCount > 180 || metrics.lineCount > 4) return 'longText'
  return 'plain'
}

// 中文注释：是什么：extractDisplayFields 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 extractDisplayFields 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function extractDisplayFields(
  text: string,
  kind: DisplayKind,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
): DisplayField[] {
  if (!text.trim()) return []
  if (kind === 'code' || kind === 'longText' || kind === 'plain' || kind === 'media') return []

  const values =
    kind === 'table'
      ? splitTableFields(text, config)
      : splitLikelyFields(text, config)

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return values.map((value, index) => {
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const mapping = config.fieldMappings.find((item) => item.index === index)
    if (mapping?.visible === false) return null
    const keyValue = keyValueField(value)
    return {
      label: keyValue?.label ?? inferFieldLabel(value, index, values, config),
      value: clampFieldValue(keyValue?.value ?? value, mapping?.maxLines),
      confidence: inferFieldConfidence(value, index, values, kind, config),
    }
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  }).filter((field): field is DisplayField => Boolean(field)).slice(0, 8)
}

// 中文注释：是什么：displayTitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayTitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayTitle(
  explicitTitle: string,
  text: string,
  kind: DisplayKind,
  fields: DisplayField[],
  config: Required<MaterialGroupDisplayConfig>,
  itemType: MaterialItemType = 'text',
  assetCount = 0,
) {
  const templatedTitle = renderDisplayTemplate(config.templates.title, {
    index: '',
    title: explicitTitle,
    rawText: text,
    fields,
    kind,
  })
  if (templatedTitle) return clampText(templatedTitle, 120)
  if (explicitTitle) return clampText(explicitTitle, 120)
  if (kind === 'media') return assetCount > 1 || itemType === 'gallery' ? `图片组 ${assetCount} 张` : '图片素材'
  if (kind === 'structured' || kind === 'table') {
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const id = fields.find((field) => field.label === '编号')?.value
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const module = fields.find((field) => field.label === '模块')?.value
    if (id && module) return clampText(`${id} ${module}`, 120)
    if (module) return clampText(module, 120)
  }

  const firstLine = firstMeaningfulLine(text)
  return clampText(firstLine || '未命名素材', kind === 'plain' ? 120 : 100)
}

// 中文注释：是什么：displayBody 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayBody 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayBody(text: string, title: string, kind: DisplayKind, duplicateBody: boolean) {
  const normalized = normalizeLineBreaks(text).trim()
  if (kind === 'structured') return ''
  if (!normalized) return ''
  if (kind === 'table' || kind === 'code') return normalized

  const lines = normalized.split('\n')
  if (duplicateBody && kind === 'longText') return lines.slice(1).join('\n').trim()
  if (duplicateBody) return ''
  if (normalizeInline(lines[0] ?? '') === normalizeInline(title)) {
    return lines.slice(1).join('\n').trim()
  }
  return normalized
}

// 中文注释：是什么：displaySummary 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displaySummary 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displaySummary(
  text: string,
  kind: DisplayKind,
  fields: DisplayField[],
  body: string,
  config: Required<MaterialGroupDisplayConfig>,
) {
  const templatedSummary = renderDisplayTemplate(config.templates.summary, {
    index: '',
    title: firstMeaningfulLine(text),
    rawText: text,
    fields,
    kind,
  })
  if (templatedSummary) return clampText(templatedSummary, 180)
  if (kind === 'structured' || kind === 'table') {
    const useful = fields
      // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .filter((field) => field.label !== '编号' && field.label !== '模块')
      // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      .map((field) => field.value)
      .slice(0, 3)
    return clampText(useful.join(' · '), 140)
  }
  return clampText(firstMeaningfulLine(body || text), 140)
}

// 中文注释：是什么：displaySubtitle 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displaySubtitle 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displaySubtitle(kind: DisplayKind, metrics: TextMetrics, assetCount: number) {
  const parts = [kindLabel(kind)]
  if (metrics.charCount) parts.push(`${metrics.lineCount || 1} 行 / ${metrics.charCount} 字符`)
  if (assetCount) parts.push(`${assetCount} 张图片`)
  return parts.join(' · ')
}

// 中文注释：是什么：displayComplexity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayComplexity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayComplexity(kind: DisplayKind, metrics: TextMetrics, fieldCount: number, assetCount: number) {
  const kindWeight = kind === 'plain' ? 1 : kind === 'structured' || kind === 'table' ? 2 : 3
  return Math.min(
    10,
    kindWeight + Math.ceil(metrics.charCount / 180) + Math.ceil(fieldCount / 4) + Math.ceil(assetCount / 4),
  )
}

// 中文注释：是什么：scoreDisplayQuality 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 scoreDisplayQuality 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function scoreDisplayQuality(input: {
  title: string
  body: string
  rawText: string
  kind: DisplayKind
  fields: DisplayField[]
  duplicateBody: boolean
  complexity: number
}): DisplayQuality {
  const titleTooLong = input.title.length > 90
  const bodyTooLong = input.body.length > 260
  const lowStructureConfidence =
    (input.kind === 'structured' || input.kind === 'table') &&
    input.fields.length > 0 &&
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    input.fields.reduce((total, field) => total + field.confidence, 0) / input.fields.length < 0.55
  const overflowRisk = input.rawText.length > 420 || input.complexity >= 7
  const tooNarrow = input.rawText.length > 180 && input.fields.length < 2
  const importantTextClipped = bodyTooLong && input.fields.length === 0
  const reasons: string[] = []

  let score = 100
  if (titleTooLong) {
    score -= 10
    reasons.push('title_too_long')
  }
  if (bodyTooLong) {
    score -= 12
    reasons.push('body_too_long')
  }
  if (lowStructureConfidence) {
    score -= 16
    reasons.push('low_structure_confidence')
  }
  if (overflowRisk) {
    score -= 10
    reasons.push('overflow_risk')
  }
  if (tooNarrow) {
    score -= 8
    reasons.push('too_narrow')
  }
  if (importantTextClipped) {
    score -= 14
    reasons.push('important_text_clipped')
  }
  if (input.duplicateBody) score -= 0

  const recommendedFallback =
    score < 60
      ? 'raw'
      : score < 75 && (input.kind === 'structured' || input.kind === 'table')
        ? 'table'
        : score < 75
          ? 'list'
          : undefined

  return {
    score: Math.max(0, Math.min(100, score)),
    duplicated: input.duplicateBody,
    overflowRisk,
    tooNarrow,
    titleTooLong,
    bodyTooLong,
    lowStructureConfidence,
    importantTextClipped,
    reasons,
    recommendedFallback,
  }
}

// 中文注释：是什么：neutralDisplayQuality 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 neutralDisplayQuality 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function neutralDisplayQuality(source: DisplayQuality): DisplayQuality {
  return {
    ...source,
    score: 100,
    overflowRisk: false,
    tooNarrow: false,
    titleTooLong: false,
    bodyTooLong: false,
    lowStructureConfidence: false,
    importantTextClipped: false,
    reasons: [],
    recommendedFallback: undefined,
  }
}

// 中文注释：是什么：displayConfidence 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayConfidence 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayConfidence(kind: DisplayKind, fields: DisplayField[], quality: DisplayQuality) {
  if (kind === 'missing') return 0
  const fieldConfidence = fields.length
    // 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    ? fields.reduce((total, field) => total + field.confidence, 0) / fields.length
    : kind === 'structured' || kind === 'table'
      ? 0.55
      : 0.82
  const qualityConfidence = quality.score / 100
  return Math.max(0, Math.min(1, (fieldConfidence * 0.55) + (qualityConfidence * 0.45)))
}

// 中文注释：是什么：displayRiskFlags 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayRiskFlags 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayRiskFlags(
  kind: DisplayKind,
  quality: DisplayQuality,
  duplicateBody: boolean,
  assetCount: number,
): DisplayRiskFlag[] {
  const flags: DisplayRiskFlag[] = []
  if (kind === 'missing') flags.push('missing')
  if (duplicateBody) flags.push('duplicate_body')
  if (quality.titleTooLong) flags.push('title_too_long')
  if (quality.bodyTooLong) flags.push('body_too_long')
  if (quality.overflowRisk) flags.push('overflow_risk')
  if (quality.tooNarrow) flags.push('too_narrow')
  if (quality.lowStructureConfidence) flags.push('low_structure_confidence')
  if (quality.importantTextClipped) flags.push('important_text_clipped')
  if (kind === 'mixed' || assetCount > 0) flags.push('mixed_content')
  return flags
}

// 中文注释：是什么：choosePreferredMode 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 choosePreferredMode 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function choosePreferredMode(
  kind: DisplayKind,
  quality: DisplayQuality,
  metrics: TextMetrics,
  fields: DisplayField[],
  config: Required<MaterialGroupDisplayConfig>,
): ResultItemDisplayMode {
  if (config.defaultMode !== 'auto') return config.defaultMode
  if (config.forceRawWhenLowConfidence && quality.score < 55) return 'raw'
  if (kind === 'missing') return 'raw'
  if (kind === 'code') return shouldRenderMarkdownDisplay(metrics.normalized, kind, config.markdown) ? 'reader' : 'raw'
  if (kind === 'table') return 'table'
  if (kind === 'media' || kind === 'mixed') return 'card'
  if (config.algorithmVariant === 'next' && quality.score < 58) return 'raw'
  if (config.algorithmVariant === 'next' && quality.score < 72 && (kind === 'structured' || kind === 'longText')) {
    return 'reader'
  }
  if (kind === 'longText') return config.preferReaderForLongText ? 'reader' : 'card'
  if (kind === 'structured') {
    if (quality.lowStructureConfidence && metrics.charCount > 220) return 'reader'
    return fields.length >= 4 ? 'table' : 'card'
  }
  if (metrics.charCount > 220 || metrics.lineCount > 5) return 'reader'
  return 'card'
}

// 中文注释：是什么：chooseLayoutHint 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 chooseLayoutHint 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function chooseLayoutHint(
  kind: DisplayKind,
  preferredMode: ResultItemDisplayMode,
  quality: DisplayQuality,
  metrics: TextMetrics,
  assetCount: number,
): DisplayLayoutHint {
  if (preferredMode === 'raw') return 'raw'
  if (preferredMode === 'reader' || kind === 'longText') return 'reader'
  if (preferredMode === 'table' || kind === 'table') return 'table'
  if (kind === 'media' || kind === 'mixed' || assetCount > 0) return 'media'
  if (quality.overflowRisk || metrics.charCount > 260) return 'wide'
  if (metrics.charCount < 80 && metrics.lineCount <= 2) return 'compact'
  return 'balanced'
}

// 中文注释：是什么：displayRuleHits 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayRuleHits 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayRuleHits(
  kind: DisplayKind,
  preferredMode: ResultItemDisplayMode,
  layoutHint: DisplayLayoutHint,
  quality: DisplayQuality,
  metrics: TextMetrics,
  fields: DisplayField[],
  duplicateBody: boolean,
  config: Required<MaterialGroupDisplayConfig>,
): DisplayRuleHit[] {
  const rules: DisplayRuleHit[] = []
  rules.push({
    id: `kind-${kind}`,
    label: kindLabel(kind),
    reason: `内容被识别为${kindLabel(kind)}，字符 ${metrics.charCount}，行数 ${metrics.lineCount}。`,
    impact: 'classify',
  })
  if (fields.length) {
    rules.push({
      id: 'fields-extracted',
      label: '字段抽取',
      reason: `抽取 ${fields.length} 个字段，平均置信度 ${Math.round((fields.reduce(
        /* 中文注释：是什么：reduce 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 reduce 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。 */
        (total, field) => total + field.confidence, 0) / fields.length) * 100)}%。`,
      impact: 'extract',
    })
  }
  if (config.fieldMappings.length) {
    rules.push({
      id: 'field-mappings',
      label: '字段映射',
      reason: `素材库配置了 ${config.fieldMappings.length} 条字段映射。`,
      impact: 'extract',
    })
  }
  if (config.templates.title || config.templates.summary || config.templates.copy) {
    rules.push({
      id: 'template-dsl',
      label: '展示模板',
      reason: '已启用模板 DSL，标题、摘要或复制内容可按字段生成。',
      impact: 'layout',
    })
  }
  if (duplicateBody) {
    rules.push({
      id: 'dedupe-title-body',
      label: '标题正文去重',
      reason: '标题与正文首行重复，正文显示时自动跳过重复内容。',
      impact: 'layout',
    })
  }
  if (quality.score < 75) {
    rules.push({
      id: 'low-quality-fallback',
      label: '低分兜底',
      reason: `展示评分 ${quality.score}，原因：${quality.reasons.join('、') || '未知'}。`,
      impact: 'quality',
    })
  }
  rules.push({
    id: `mode-${preferredMode}`,
    label: '展示模式',
    reason: `最终推荐 ${displayModeLabel(preferredMode === 'reader' ? 'card' : preferredMode)}${preferredMode === 'reader' ? ' / 阅读模式' : ''}，布局 ${layoutHint}。`,
    impact: 'mode',
  })
  return rules
}

// 中文注释：是什么：displayDiagnostics 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 displayDiagnostics 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function displayDiagnostics(
  kind: DisplayKind,
  preferredMode: ResultItemDisplayMode,
  quality: DisplayQuality,
  metrics: TextMetrics,
  config: Required<MaterialGroupDisplayConfig>,
  rules: DisplayRuleHit[],
): DisplayDiagnostics {
  const qualityReason = quality.reasons.length ? quality.reasons.join(', ') : 'stable'
  return {
    algorithmVersion: DISPLAY_ALGORITHM_VERSION,
    configVersion: config.version,
    presetId: config.presetId,
    // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    modeReason: rules.find((rule) => rule.impact === 'mode')?.reason ?? `${kind}:${preferredMode}`,
    qualityReason,
    metrics: {
      charCount: metrics.charCount,
      lineCount: metrics.lineCount,
      tokenCount: metrics.tokenCount,
      cjkRatio: Number(metrics.cjkRatio.toFixed(3)),
      tableLike: metrics.tableLike,
      codeLike: metrics.codeLike,
    },
  }
}

// 中文注释：是什么：isDuplicateBody 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isDuplicateBody 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isDuplicateBody(title: string, text: string, kind: DisplayKind) {
  if (!title || !text.trim()) return false
  if (kind === 'structured') return true
  if (kind === 'code' || kind === 'table') return false
  if (kind === 'longText') {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    const lines = normalizeLineBreaks(text).split('\n').map((line) => line.trim()).filter(Boolean)
    return lines.length > 1 && normalizeInline(lines[0]) === normalizeInline(title)
  }
  const firstLine = firstMeaningfulLine(text)
  return normalizeInline(firstLine) === normalizeInline(title) || textSimilarity(title, text) > 0.72
}

// 中文注释：是什么：splitTableFields 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitTableFields 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitTableFields(
  text: string,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
) {
  const configured = splitConfiguredFields(text, config)
  if (configured.length) return configured

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const lines = normalizeLineBreaks(text).split('\n').map((line) => line.trim()).filter(Boolean)
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const firstDataLine = lines.find((line) => !/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line)) ?? ''
  if (firstDataLine.includes('\t')) return compactParts(firstDataLine.split('\t'))
  if (firstDataLine.includes('|')) return compactParts(firstDataLine.split('|'))
  if (firstDataLine.includes(',')) return compactParts(firstDataLine.split(','))
  return compactParts(firstDataLine.split(/[^\S\r\n]{2,}/))
}

// 中文注释：是什么：splitLikelyFields 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitLikelyFields 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitLikelyFields(
  text: string,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
) {
  const configured = splitConfiguredFields(text, config)
  if (configured.length) return configured

  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const lines = normalizeLineBreaks(text).split('\n').map((line) => line.trim()).filter(Boolean)
  const keyValueLines = lines.filter(isKeyValueLine)
  if (keyValueLines.length >= 3) return keyValueLines

  const line = firstMeaningfulLine(text)
  if (!line) return []
  if (line.includes('\t')) return compactParts(line.split('\t'))
  if (/[^\S\r\n]{2,}/.test(line)) return compactParts(line.split(/[^\S\r\n]{2,}/))

  const whitespaceParts = compactParts(line.split(/\s+/))
  if (config.fieldLabels.length >= whitespaceParts.length && whitespaceParts.length >= 3) return whitespaceParts
  if (whitespaceParts.length >= 4) return mergeShortFieldParts(whitespaceParts, config)

  const punctuationParts = compactParts(line.split(/[，,；;|]/))
  return punctuationParts.length >= 3 ? punctuationParts : whitespaceParts
}

// 中文注释：是什么：splitConfiguredFields 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitConfiguredFields 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitConfiguredFields(
  text: string,
  config: Required<MaterialGroupDisplayConfig>,
) {
  const source = config.fieldSource
  if (source.type === 'auto') return []
  const normalized = normalizeLineBreaks(text).trim()
  if (!normalized) return []

  if (source.type === 'json') return splitJsonFields(normalized, config)
  if (source.type === 'regex') return splitRegexFields(normalized, config)
  if (source.type === 'line') {
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return normalizeLineBreaks(normalized).split('\n').map((line) => normalizeInline(line)).filter(Boolean)
  }
  if (source.type === 'separator') return splitSeparatorFields(normalized, source)
  return []
}

// 中文注释：是什么：splitJsonFields 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitJsonFields 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitJsonFields(text: string, config: Required<MaterialGroupDisplayConfig>) {
  try {
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
    const source = parsed as Record<string, unknown>
    if (config.fieldMappings.length) {
      return config.fieldMappings
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .map((mapping) => source[mapping.sourceKey || mapping.label || mapping.role || ''])
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .map((value) => normalizeInline(formatFieldSourceValue(value)))
        .filter(Boolean)
    }
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return Object.values(source).map((value) => normalizeInline(formatFieldSourceValue(value))).filter(Boolean)
  } catch {
    return []
  }
}

// 中文注释：是什么：splitRegexFields 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitRegexFields 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitRegexFields(text: string, config: Required<MaterialGroupDisplayConfig>) {
  if (!config.fieldSource.pattern) return []
  if (!isSafeFieldRegexPattern(config.fieldSource.pattern)) return []
  try {
    const pattern = new RegExp(config.fieldSource.pattern, 's')
    const match = pattern.exec(text.slice(0, DISPLAY_REGEX_MAX_INPUT_CHARS))
    if (!match) return []
    if (config.fieldMappings.length) {
      return config.fieldMappings
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .map((mapping) => {
          if (mapping.sourceKey && match.groups?.[mapping.sourceKey]) return match.groups[mapping.sourceKey]
          return match[mapping.index + 1]
        })
        // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
        .map((value) => normalizeInline(value))
        .filter(Boolean)
    }
    // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    return match.slice(1).map((value) => normalizeInline(value)).filter(Boolean)
  } catch {
    return []
  }
}

// 中文注释：是什么：isSafeFieldRegexPattern 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isSafeFieldRegexPattern 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isSafeFieldRegexPattern(pattern: string) {
  const source = pattern.trim()
  if (!source || source.length > DISPLAY_REGEX_MAX_PATTERN_CHARS) return false
  if (/\\[1-9]/.test(source)) return false
  if (/\(\?(?:=|!|<=|<!)/.test(source)) return false

  const compact = source.replace(/\\./g, '')
  const repeatedGroupWithInnerRepeat = /\((?:[^()[\]]|\[[^\]]*\])*(?:[+*]|\{\d+(?:,\d*)?})(?:[^()[\]]|\[[^\]]*\])*\)\s*(?:[+*]|\{\d*(?:,\d*)?\})/
  if (repeatedGroupWithInnerRepeat.test(compact)) return false

  const repeatedAlternationGroup = /\((?:[^()[\]]|\[[^\]]*\])*\|(?:[^()[\]]|\[[^\]]*\])*\)\s*(?:[+*]|\{\d*(?:,\d*)?\})/
  if (repeatedAlternationGroup.test(compact)) return false

  return !/(?:\.\*|\.\+).*(?:\.\*|\.\+)/.test(compact)
}

// 中文注释：是什么：splitSeparatorFields 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 splitSeparatorFields 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function splitSeparatorFields(text: string, source: DisplayFieldSourceConfig) {
  const line = firstMeaningfulLine(text)
  if (!line) return []
  if (source.separator === 'tab') return compactParts(line.split('\t'))
  if (source.separator === 'comma') return compactParts(line.split(','))
  if (source.separator === 'pipe') return compactParts(line.split('|'))
  if (source.separator === 'space') return compactParts(line.split(/\s+/))
  if (source.separator === 'custom' && source.customSeparator) {
    return compactParts(line.split(source.customSeparator))
  }
  if (line.includes('\t')) return compactParts(line.split('\t'))
  if (line.includes('|')) return compactParts(line.split('|'))
  if (line.includes(',')) return compactParts(line.split(','))
  return compactParts(line.split(/\s+/))
}

// 中文注释：是什么：formatFieldSourceValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 formatFieldSourceValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function formatFieldSourceValue(value: unknown) {
  if (Array.isArray(value)) return value.map(safeText).filter(Boolean).join('，')
  if (value && typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return ''
    }
  }
  return safeText(value)
}

// 中文注释：是什么：clampFieldValue 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clampFieldValue 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clampFieldValue(value: string, maxLines?: number) {
  if (!maxLines) return value
  return normalizeLineBreaks(value).split('\n').slice(0, maxLines).join('\n').trim()
}

// 中文注释：是什么：isKeyValueLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isKeyValueLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isKeyValueLine(line: string) {
  return /^[^:=：]{1,18}\s*[:：=]\s*\S/.test(line.trim())
}

// 中文注释：是什么：keyValueField 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 keyValueField 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function keyValueField(value: string) {
  const match = value.match(/^([^:=：]{1,18})\s*[:：=]\s*(.+)$/)
  if (!match) return null
  return {
    label: normalizeInline(match[1]),
    value: normalizeInline(match[2]),
  }
}

// 中文注释：是什么：isQuestionAnswerBlock 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isQuestionAnswerBlock 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isQuestionAnswerBlock(lines: string[]) {
  if (lines.length < 2) return false
  const firstLines = lines.slice(0, 4).join('\n')
  return /(^|\n)\s*(问题|问|Q)[:：]/i.test(firstLines) && /(^|\n)\s*(答案|答|A)[:：]/i.test(firstLines)
}

// 中文注释：是什么：mergeShortFieldParts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 mergeShortFieldParts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function mergeShortFieldParts(parts: string[], config: Required<MaterialGroupDisplayConfig>) {
  const result: string[] = []
  for (const part of parts) {
    const previous = result[result.length - 1]
    if (
      previous &&
      previous.length <= 2 &&
      part.length <= 4 &&
      !/^\d+/.test(previous) &&
      // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      !config.actionWords.some((word) => part.includes(word))
    ) {
      result[result.length - 1] = `${previous} ${part}`
    } else {
      result.push(part)
    }
  }
  return result
}

// 中文注释：是什么：inferFieldLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 inferFieldLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function inferFieldLabel(
  value: string,
  index: number,
  values: string[],
  config: Required<MaterialGroupDisplayConfig>,
) {
  const keyValue = keyValueField(value)
  if (keyValue?.label) return keyValue.label
  // 中文注释：是什么：find 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 find 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const mappedLabel = config.fieldMappings.find((mapping) => mapping.index === index)?.label
  if (mappedLabel) return mappedLabel
  const configuredLabel = config.fieldLabels[index]
  if (configuredLabel) return configuredLabel
  if (/^\d+([.、-]\d+)*$/.test(value)) return '编号'
  if (index === 0 && /^\d+/.test(value)) return '编号'
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (index <= 1 && value.length <= 12 && !config.actionWords.some((word) => value.includes(word))) return '模块'
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (config.actionWords.some((word) => value.includes(word))) return '动作'
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (config.resultWords.some((word) => value.includes(word))) return value.includes('支撑') ? '价值' : '结果'
  if (index === values.length - 1) return '结果'
  return index <= 3 ? '对象' : `字段 ${index + 1}`
}

// 中文注释：是什么：inferFieldConfidence 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 inferFieldConfidence 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function inferFieldConfidence(
  value: string,
  index: number,
  values: string[],
  kind: DisplayKind,
  config: Required<MaterialGroupDisplayConfig>,
) {
  if (keyValueField(value)) return 0.86
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (config.fieldMappings.some((mapping) => mapping.index === index)) return 0.94
  if (config.fieldLabels[index]) return 0.9
  if (/^\d+([.、-]\d+)*$/.test(value)) return 0.95
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (config.actionWords.some((word) => value.includes(word))) return 0.82
  // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  if (config.resultWords.some((word) => value.includes(word))) return 0.78
  if (index <= 1 && value.length <= 12) return 0.72
  if (kind === 'table' && values.length >= 3) return 0.68
  return 0.52
}

// 中文注释：是什么：isCodeLike 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isCodeLike 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isCodeLike(text: string, lines: string[]) {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (/^[{[]/.test(trimmed)) {
    try {
      JSON.parse(trimmed)
      return true
    } catch {
      // Continue with syntax heuristics.
    }
  }
  return /(^|\n)\s*(import|export|const|let|function|class|SELECT|INSERT|UPDATE|DELETE|CREATE)\b/i.test(text) ||
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    lines.some((line) => /^\[?\d{4}-\d{2}-\d{2}/.test(line) && /\b(INFO|WARN|ERROR|DEBUG)\b/i.test(line)) ||
    // 中文注释：是什么：some 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 some 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
    lines.some((line) => /[{}()[\];]|=>|<\/?[a-z][\s>]/i.test(line)) && lines.length > 1
}

// 中文注释：是什么：hasFencedCodeBlock 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hasFencedCodeBlock 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hasFencedCodeBlock(text: string) {
  return /```[\s\S]*?```/.test(text)
}

// 中文注释：是什么：hasMarkdownSignal 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 hasMarkdownSignal 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function hasMarkdownSignal(text: string) {
  return hasFencedCodeBlock(text) ||
    /(^|\n)\s{0,3}#{1,6}\s+\S/.test(text) ||
    /(^|\n)\s{0,3}>\s+\S/.test(text) ||
    /(^|\n)\s{0,3}(?:[-*+]|\d+[.)])\s+\S/.test(text) ||
    /(^|\n)\s*\|.+\|\s*\n\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?/.test(text) ||
    /\[[^\]\n]{1,80}\]\((https?:\/\/|mailto:)[^)]+\)/i.test(text)
}

// 中文注释：是什么：isTableLike 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isTableLike 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isTableLike(text: string, lines: string[], tabCount: number, longSpaceCount: number) {
  if (tabCount >= 1) return true
  if (lines.length >= 2 && lines[0]?.includes('|') && /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(lines[1] ?? '')) {
    return true
  }
  if (longSpaceCount >= 2) return true
  const csvColumns = compactParts(firstMeaningfulLine(text).split(',')).length
  return csvColumns >= 4
}

// 中文注释：是什么：textSimilarity 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 textSimilarity 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function textSimilarity(left: string, right: string) {
  const normalizedLeft = normalizeInline(left)
  const normalizedRight = normalizeInline(right)
  if (!normalizedLeft || !normalizedRight) return 0
  if (normalizedRight.includes(normalizedLeft) && normalizedLeft.length / normalizedRight.length > 0.62) return 0.8

  const leftTokens = new Set(normalizedLeft.split(/\s+/).filter(Boolean))
  const rightTokens = new Set(normalizedRight.split(/\s+/).filter(Boolean))
  if (!leftTokens.size || !rightTokens.size) return 0
  // 中文注释：是什么：filter 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 filter 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length
  return intersection / Math.max(leftTokens.size, rightTokens.size)
}

// 中文注释：是什么：kindLabel 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 kindLabel 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function kindLabel(kind: DisplayKind) {
  if (kind === 'structured') return '结构化'
  if (kind === 'table') return '表格'
  if (kind === 'longText') return '长文本'
  if (kind === 'media') return '图片'
  if (kind === 'mixed') return '图文'
  if (kind === 'code') return '代码'
  if (kind === 'missing') return '缺失'
  return '文本'
}

// 中文注释：是什么：firstMeaningfulLine 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 firstMeaningfulLine 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function firstMeaningfulLine(text: unknown) {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return normalizeLineBreaks(text).split('\n').map((line) => line.trim()).find(Boolean) ?? ''
}

// 中文注释：是什么：normalizeLineBreaks 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeLineBreaks 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeLineBreaks(text: unknown) {
  return safeText(text).replace(/\r\n|\r/g, '\n')
}

// 中文注释：是什么：normalizeInline 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeInline 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeInline(text: unknown) {
  return normalizeLineBreaks(text).replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim()
}

// 中文注释：是什么：normalizeConfigText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 normalizeConfigText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function normalizeConfigText(value: unknown) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return normalizeInline(value)
  }
  return ''
}

// 中文注释：是什么：safeText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 safeText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

// 中文注释：是什么：isDisplayRecord 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 isDisplayRecord 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function isDisplayRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

// 中文注释：是什么：compactParts 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 compactParts 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function compactParts(parts: string[]) {
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  return parts.map((part) => normalizeInline(part)).filter(Boolean)
}

// 中文注释：是什么：renderDisplayTemplate 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 renderDisplayTemplate 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function renderDisplayTemplate(
  template: string | undefined,
  context: {
    index: string
    title: string
    rawText: string
    fields: DisplayField[]
    kind: DisplayKind
  },
) {
  if (!template) return ''
  // 中文注释：是什么：map 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 map 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const fieldMap = new Map(context.fields.map((field) => [normalizeInline(field.label), field.value]))
  // 中文注释：是什么：replace 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 replace 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
  const result = template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, token: string) => {
    const key = normalizeInline(token)
    if (key === 'index' || key === '序号') return context.index
    if (key === 'title' || key === '标题') return context.title
    if (key === 'kind' || key === '类型') return kindLabel(context.kind)
    if (key === 'raw' || key === '原文') return clampText(context.rawText, 180)
    return fieldMap.get(key) ?? ''
  })
  return normalizeInline(result.replace(/\s*[-·|:：]\s*$/, ''))
}

// 中文注释：是什么：clampText 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 clampText 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
function clampText(text: string, maxLength: number) {
  const normalized = normalizeInline(text)
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized
}
