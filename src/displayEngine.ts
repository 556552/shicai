import type { MaterialItemType } from './resultTypes'
import { isSafeRegexPattern } from '../shared/safeRegex.mjs'
import { hasChineseOutlineSignal, hasMathSignal, hasMermaidSignal, hasStructuredDocumentSignal, isStandaloneMermaidSource, readableMarkdownTitle, visibleMarkdownCopyText } from './markdownUtils'

export const DISPLAY_ALGORITHM_VERSION = 'display-v2.5'
export const DISPLAY_CONFIG_VERSION = 6
export const DEFAULT_MARKDOWN_RENDER_CHARS = 8 * 1024 * 1024
export const DEFAULT_MARKDOWN_AUTO_RENDER_CHARS = 1024 * 1024
export const DEFAULT_MARKDOWN_CODE_HIGHLIGHT_CHARS = 20000
const MARKDOWN_SIGNAL_SAMPLE_CHARS = 32 * 1024
const MARKDOWN_MATH_EXPRESSION_MAX_CHARS = 12000
const MARKDOWN_MATH_TOTAL_MAX_CHARS = 80000
const MARKDOWN_MATH_EXPRESSION_MAX_COUNT = 2000
const DISPLAY_REGEX_MAX_PATTERN_CHARS = 240
const DISPLAY_REGEX_MAX_INPUT_CHARS = 12000
const DISPLAY_ANALYSIS_MAX_CHARS = 200000
const DOCUMENT_AUTO_MODE_RATIO = 0.6

export type ResultDisplayMode = 'auto' | 'document' | 'card' | 'list' | 'table' | 'raw'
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
  outlineMode?: DisplayOutlineMode
  /** @deprecated 旧配置兼容；新配置请使用 outlineMode。 */
  showOutline?: boolean
  /** 正文里的网址、www 与邮箱是否做成可点击链接。默认开启。 */
  linkify?: boolean
}

export type DisplayOutlineMode = 'auto' | 'always' | 'off'

export type DisplayMarkdownConfig = {
  enabled?: boolean
  autoDetect?: boolean
  renderMermaid?: boolean
  maxRenderChars?: number
  highlightCode?: boolean
  showLineNumbers?: boolean
  showCodeHeader?: boolean
  maxHighlightChars?: number
  /** 渲染期开关；持久化配置在 reader.linkify。 */
  linkify?: boolean
}

export type MarkdownRenderDecision = {
  render: boolean
  reason: 'disabled' | 'empty' | 'max_chars' | 'complexity' | 'unsupported' | null
  canForce: boolean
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
  recommendedFallback?: Exclude<ResultDisplayMode, 'auto' | 'card' | 'document'>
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
      reader: { lineHeight: 'relaxed', outlineMode: 'always' },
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
      reader: { lineHeight: 'relaxed', outlineMode: 'always' },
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

export function buildDisplayItem(input: DisplayInput): DisplayItem {
  try {
    return buildDisplayItemInternal(input)
  } catch {
    // A malformed item must not prevent the remaining result set from rendering.
    return buildFallbackDisplayItem(input)
  }
}

function buildDisplayItemInternal(input: DisplayInput): DisplayItem {
  const source = input && typeof input === 'object' ? input : {} as DisplayInput
  if (source.missing) {
    return buildMissingItem(source)
  }

  const rawText = safeText(source.text)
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

export function buildPendingDisplayItem(input: DisplayInput, status: 'pending' | 'fallback' = 'pending'): DisplayItem {
  const source = input && typeof input === 'object' ? input : {} as DisplayInput
  const rawText = safeText(safeRecordValue(source, 'text'))
  const pending = status === 'pending'
  // Worker 返回前只读取有限前缀，避免超长正文仍在主线程执行整篇换行和词元统计。
  const analysisText = rawText.slice(0, 4096)
  const title = normalizeInline(safeText(safeRecordValue(source, 'title')).slice(0, 320)) || clampText(firstMeaningfulLine(analysisText) || (pending ? '正在排版' : '正文'), 80)
  const quality: DisplayQuality = {
    score: 70,
    duplicated: false,
    overflowRisk: rawText.length > 420,
    tooNarrow: false,
    titleTooLong: title.length > 90,
    bodyTooLong: rawText.length > 260,
    lowStructureConfidence: false,
    importantTextClipped: false,
    reasons: [pending ? 'worker_pending' : 'bounded_fallback'],
    recommendedFallback: rawText.length > 260 ? 'raw' : undefined,
  }

  return {
    id: safeText(safeRecordValue(source, 'id')) || 'display-item',
    index: normalizeCount(safeRecordValue(source, 'index'), 0),
    kind: safeRecordValue(source, 'missing') ? 'missing' : 'plain',
    preferredMode: rawText.length > 260 ? 'raw' : 'list',
    layoutHint: rawText.length > 260 ? 'raw' : 'balanced',
    confidence: 0.45,
    riskFlags: rawText.length > 420 ? ['overflow_risk'] : [],
    title,
    subtitle: pending ? '异步排版中' : '已安全展示原文',
    summary: clampText(firstMeaningfulLine(analysisText), 140),
    fields: [],
    body: analysisText.length > 1200 ? `${analysisText.slice(0, 1199)}…` : analysisText,
    rawText,
    duplicateBody: false,
    complexity: 1,
    quality,
    rules: [{
      id: pending ? 'worker-pending' : 'bounded-fallback',
      label: pending ? '异步排版' : '安全原文',
      reason: pending
        ? '展示算法正在 Web Worker 中分批计算，先使用轻量占位保证页面可交互。'
        : '当前环境无法异步分析超长正文，已使用有界原文视图保证页面可交互。',
      impact: 'fallback',
    }],
    diagnostics: {
      algorithmVersion: DISPLAY_ALGORITHM_VERSION,
      configVersion: DISPLAY_CONFIG_VERSION,
      presetId: 'default',
      modeReason: pending ? 'worker pending' : 'bounded fallback',
      qualityReason: pending ? 'worker_pending' : 'bounded_fallback',
      metrics: {
        charCount: rawText.length,
        lineCount: analysisText ? normalizeLineBreaks(analysisText).split('\n').length : 0,
        tokenCount: analysisText ? analysisText.split(/\s+/).filter(Boolean).length : 0,
        cjkRatio: 0,
        tableLike: false,
        codeLike: false,
      },
    },
  }
}

function buildFallbackDisplayItem(input: unknown): DisplayItem {
  const id = safeText(safeRecordValue(input, 'id')) || 'display-item'
  const index = normalizeCount(safeRecordValue(input, 'index'), 0)
  if (safeRecordValue(input, 'missing')) return buildMissingItem({ id, index, missing: true })

  const rawText = safeText(safeRecordValue(input, 'text'))
  const title = clampText(
    normalizeInline(safeRecordValue(input, 'title')) || firstMeaningfulLine(rawText) || '未命名素材',
    120,
  )
  const body = rawText
  const lineCount = countMeaningfulTextLines(body)
  const overflowRisk = body.length > 420
  const quality: DisplayQuality = {
    score: body ? 55 : 70,
    duplicated: false,
    overflowRisk,
    tooNarrow: false,
    titleTooLong: title.length > 90,
    bodyTooLong: body.length > 260,
    lowStructureConfidence: true,
    importantTextClipped: false,
    reasons: ['algorithm_fallback'],
    recommendedFallback: 'raw',
  }

  return {
    id,
    index,
    kind: 'plain',
    preferredMode: 'raw',
    layoutHint: 'raw',
    confidence: 0,
    riskFlags: overflowRisk ? ['overflow_risk', 'low_structure_confidence'] : ['low_structure_confidence'],
    title,
    subtitle: body ? `文本 · ${lineCount} 行 / ${body.length} 字符` : '文本',
    summary: clampText(firstMeaningfulLine(body), 140),
    fields: [],
    body,
    rawText,
    duplicateBody: isDuplicateBody(title, body, 'plain'),
    complexity: overflowRisk ? 10 : 1,
    quality,
    rules: [{
      id: 'algorithm-fallback',
      label: '原文兜底',
      reason: '单条素材无法完成结构分析，已隔离异常并保留原文。',
      impact: 'fallback',
    }],
    diagnostics: {
      algorithmVersion: DISPLAY_ALGORITHM_VERSION,
      configVersion: DISPLAY_CONFIG_VERSION,
      presetId: 'default',
      modeReason: 'algorithm fallback',
      qualityReason: 'algorithm_fallback',
      metrics: {
        charCount: body.length,
        lineCount,
        tokenCount: 0,
        cjkRatio: 0,
        tableLike: false,
        codeLike: false,
      },
    },
  }
}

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

  const documentCount = sourceItems.filter((item) =>
    item.preferredMode === 'reader' && (item.kind === 'code' || item.diagnostics.metrics.lineCount > 1),
  ).length
  if (documentCount >= Math.max(1, Math.ceil(sourceItems.length * DOCUMENT_AUTO_MODE_RATIO))) return 'document'
  const lowQualityCount = sourceItems.filter((item) => item.quality.score < 60).length
  if (lowQualityCount >= Math.max(3, sourceItems.length * 0.35)) return 'raw'
  if (safeTotalCount >= 1000) return 'list'
  if (sourceItems.some((item) => item.kind === 'table')) return 'table'
  if (safeTotalCount >= 120 && sourceItems.every((item) => item.kind === 'plain')) return 'list'
  return 'card'
}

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

function incrementDisplayCount<T extends string>(counts: Partial<Record<T, number>>, key: T) {
  counts[key] = (counts[key] ?? 0) + 1
}

function normalizeDisplayItems(items: unknown): DisplayItem[] {
  if (!Array.isArray(items)) return []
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

export function compareDisplayAlgorithms(
  inputs: DisplayInput[],
  options: DisplayAlgorithmComparisonOptions = {},
): DisplayAlgorithmComparison {
  const sourceInputs = Array.isArray(inputs) ? inputs : []
  const safeOptions = options && typeof options === 'object' ? options : {}
  const totalCount = normalizeCount(safeOptions.totalCount, sourceInputs.length)
  const beforeConfig = { algorithmVariant: 'stable' as const, ...safeOptions.beforeConfig }
  const afterConfig = { algorithmVariant: 'next' as const, ...safeOptions.afterConfig }
  const beforeItems = sourceInputs.map((input) => buildDisplayItem(withDisplayConfigOverrides(input, beforeConfig)))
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
    const addedRiskFlags = after.riskFlags.filter((flag) => !before.riskFlags.includes(flag))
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

function withDisplayConfigOverrides(input: DisplayInput, overrides: MaterialGroupDisplayConfig): DisplayInput {
  const source: unknown = input
  return {
    id: safeText(safeRecordValue(source, 'id')),
    index: normalizeCount(safeRecordValue(source, 'index'), 0),
    title: safeRecordValue<DisplayInput['title']>(source, 'title'),
    text: safeRecordValue<DisplayInput['text']>(source, 'text'),
    itemType: safeRecordValue<DisplayInput['itemType']>(source, 'itemType'),
    assetCount: safeRecordValue<DisplayInput['assetCount']>(source, 'assetCount'),
    missing: Boolean(safeRecordValue(source, 'missing')),
    config: mergeDisplayConfig(
      safeRecordValue<MaterialGroupDisplayConfig | null>(source, 'config'),
      overrides,
    ),
  }
}

function mergeDisplayConfig(
  source: MaterialGroupDisplayConfig | null | undefined,
  overrides: MaterialGroupDisplayConfig,
): MaterialGroupDisplayConfig {
  try {
    return {
      ...(source ?? {}),
      ...overrides,
      fieldSource: { ...(source?.fieldSource ?? {}), ...(overrides.fieldSource ?? {}) },
      templates: { ...(source?.templates ?? {}), ...(overrides.templates ?? {}) },
      reader: { ...(source?.reader ?? {}), ...(overrides.reader ?? {}) },
      markdown: { ...(source?.markdown ?? {}), ...(overrides.markdown ?? {}) },
      featureFlags: { ...(source?.featureFlags ?? {}), ...(overrides.featureFlags ?? {}) },
    }
  } catch {
    return overrides
  }
}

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

export function visibleRawText(item: DisplayItem) {
  return item.rawText || item.title || item.summary
}

export function shouldRenderMarkdownDisplay(
  text: string,
  kind: DisplayKind,
  config?: DisplayMarkdownConfig | null,
  options?: { allowComplex?: boolean; force?: boolean; maxMathExpressions?: number },
) {
  return markdownRenderDecision(text, kind, config, options).render
}

export function markdownRenderDecision(
  text: string,
  kind: DisplayKind,
  config?: DisplayMarkdownConfig | null,
  options?: { allowComplex?: boolean; force?: boolean; maxMathExpressions?: number },
): MarkdownRenderDecision {
  const markdown = normalizeMarkdownConfig(config)
  const configuredMathLimit = options?.maxMathExpressions
  // 列表可收紧公式预算；默认详情沿用原上限，调用方不能放宽硬限制。
  const maxMathExpressions = typeof configuredMathLimit === 'number' && Number.isFinite(configuredMathLimit)
    ? Math.max(1, Math.min(MARKDOWN_MATH_EXPRESSION_MAX_COUNT, Math.floor(configuredMathLimit)))
    : MARKDOWN_MATH_EXPRESSION_MAX_COUNT
  if (!markdown.enabled) return { render: false, reason: 'disabled', canForce: false }
  // 超长正文只采样首尾识别能力，避免自动模式在主线程反复扫描整段原文。
  if (text.length > markdown.maxRenderChars) return { render: false, reason: 'max_chars', canForce: false }
  const signalText = !options?.allowComplex && text.length > DEFAULT_MARKDOWN_AUTO_RENDER_CHARS
    ? markdownSignalSample(text)
    : text
  if (!/\S/.test(signalText)) {
    return { render: false, reason: text.length === signalText.length ? 'empty' : 'unsupported', canForce: false }
  }
  const supported = options?.force ||
    (options?.allowComplex && markdown.autoDetect && kind !== 'code') ||
    (markdown.renderMermaid && hasMermaidSignal(signalText)) ||
    hasMathSignal(signalText) ||
    (markdown.autoDetect && (
      kind === 'mixed' ||
      hasMarkdownSignal(signalText) ||
      (kind === 'code' && hasFencedCodeBlock(signalText))
    ))
  if (!supported) {
    return { render: false, reason: 'unsupported', canForce: canForceUnsupportedMarkdown(signalText) }
  }
  if (!options?.allowComplex && text.length > DEFAULT_MARKDOWN_AUTO_RENDER_CHARS) {
    if (exceedsMarkdownMathHardBudget(signalText, maxMathExpressions)) return { render: false, reason: 'complexity', canForce: false }
    return { render: false, reason: 'complexity', canForce: true }
  }
  // 单个超大公式会让 KaTeX 成倍扩增 DOM；这是不可通过“尝试排版”绕过的硬限制。
  if (exceedsMarkdownMathHardBudget(text, maxMathExpressions)) return { render: false, reason: 'complexity', canForce: false }
  if (exceedsMarkdownAbsoluteNodeBudget(text)) return { render: false, reason: 'complexity', canForce: false }
  const normalized = normalizeLineBreaks(text).trim()
  if (normalized.length > markdown.maxRenderChars) return { render: false, reason: 'max_chars', canForce: false }
  if (!options?.allowComplex && normalized.length > DEFAULT_MARKDOWN_AUTO_RENDER_CHARS) {
    return { render: false, reason: 'complexity', canForce: true }
  }
  if (!options?.allowComplex && exceedsAutomaticMarkdownBudget(normalized)) {
    return { render: false, reason: 'complexity', canForce: true }
  }
  return { render: true, reason: null, canForce: false }
}

export function markdownFallbackNotice(decision: MarkdownRenderDecision) {
  if (decision.render || !decision.reason || decision.reason === 'empty') return null
  if (decision.reason === 'unsupported' && !decision.canForce) return null
  if (decision.reason === 'disabled') {
    return { message: 'Markdown 排版已关闭，已显示原文。', canForce: false }
  }
  if (decision.reason === 'max_chars') {
    return { message: '正文超过安全排版上限，已显示完整原文。', canForce: decision.canForce }
  }
  if (decision.reason === 'complexity') {
    return {
      message: decision.canForce ? '正文结构较复杂，已显示完整原文。' : '单条公式或节点过多，已显示完整原文，避免页面卡死。',
      canForce: decision.canForce,
    }
  }
  // 普通多行文本沿用原文展示，保留手动排版入口，无需提示异常。
  return { message: '', canForce: decision.canForce }
}

function canForceUnsupportedMarkdown(text: string) {
  if (hasStructuredDocumentSignal(text) || hasMathSignal(text) || hasMermaidSignal(text)) return true
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line.trim())
  return lines.length >= 3
}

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
  // 派生字段只服务于排版；默认复制始终返回原文，避免结构识别改变用户保存的内容。
  return visibleRawText(item)
}

/** 复制「看见的内容」：围栏和加粗标记不进剪贴板，导出 Markdown / 复制无损正文仍走原文。 */
export function displayVisibleCopyText(item: DisplayItem, config?: MaterialGroupDisplayConfig | null) {
  const normalizedConfig = normalizeDisplayConfig(config)
  const templated = renderDisplayTemplate(normalizedConfig.templates.copy, {
    index: `${item.index + 1}`,
    title: item.title,
    rawText: item.rawText,
    fields: item.fields,
    kind: item.kind,
  })
  if (templated) return templated
  return visibleMarkdownCopyText(visibleRawText(item))
}

export function displayModeLabel(mode: ResultDisplayMode) {
  if (mode === 'auto') return '自动'
  if (mode === 'document') return '连续阅读'
  if (mode === 'card') return '卡片'
  if (mode === 'list') return '清单'
  if (mode === 'table') return '表格'
  return '原文'
}

export function normalizeDisplayConfig(
  config: MaterialGroupDisplayConfig | null | undefined = {},
): Required<MaterialGroupDisplayConfig> {
  try {
    return normalizeDisplayConfigInternal(config)
  } catch {
    return normalizeDisplayConfigInternal({})
  }
}

function normalizeDisplayConfigInternal(
  config: MaterialGroupDisplayConfig | null | undefined,
): Required<MaterialGroupDisplayConfig> {
  const source: Partial<MaterialGroupDisplayConfig> = isDisplayRecord(config) ? config : {}
  const preset = DISPLAY_PRESETS.find((item) => item.id === source.presetId)?.config ?? DISPLAY_PRESETS[0].config
  const fieldLabels = normalizeConfigStringList(source.fieldLabels ?? preset.fieldLabels, 12)
  const fieldMappings = normalizeFieldMappings(source.fieldMappings ?? preset.fieldMappings)
  const fieldSource = normalizeFieldSource(source.fieldSource ?? preset.fieldSource)
  const reader = normalizeReaderConfig(source.reader ?? preset.reader)
  const markdown = normalizeMarkdownConfig(source.markdown ?? preset.markdown, Number(source.version ?? 0) < DISPLAY_CONFIG_VERSION)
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

function isResultDisplayMode(value: unknown): value is ResultDisplayMode {
  return value === 'auto' || value === 'document' || value === 'card' || value === 'list' || value === 'table' || value === 'raw'
}

function isResultItemDisplayMode(value: unknown): value is ResultItemDisplayMode {
  return value === 'reader' || (isResultDisplayMode(value) && value !== 'auto')
}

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

function isDisplayPresetId(value: unknown): value is DisplayPresetId {
  return DISPLAY_PRESETS.some((preset) => preset.id === value)
}

function normalizeWordList(value: unknown, fallback: string[]) {
  if (!Array.isArray(value)) return fallback
  const words = value
    .map((word) => normalizeConfigText(word))
    .filter(Boolean)
    .slice(0, 80)
  return words.length ? words : fallback
}

function normalizeConfigStringList(value: unknown, limit: number) {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => normalizeConfigText(item))
    .filter(Boolean)
    .slice(0, limit)
}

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

function normalizeFieldMaxLines(value: unknown) {
  const lines = safeNumber(value)
  if (typeof lines !== 'number') return undefined
  return Number.isInteger(lines) && lines > 0 && lines <= 12 ? lines : undefined
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : undefined
  } catch {
    return undefined
  }
}

function normalizeCount(value: unknown, fallback: number) {
  return Math.max(0, Math.floor(safeNumber(value) ?? fallback))
}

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

function normalizeTemplateValue(value: unknown) {
  const text = normalizeConfigText(value)
  return text.length > 240 ? text.slice(0, 240) : text
}

function normalizeReaderConfig(value: unknown): DisplayReaderConfig {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<DisplayReaderConfig>
    : {}
  const outlineMode = displayOutlineMode(source)
  return {
    fontScale: source.fontScale === 'small' || source.fontScale === 'large' ? source.fontScale : 'standard',
    lineHeight: source.lineHeight === 'compact' || source.lineHeight === 'relaxed' ? source.lineHeight : 'standard',
    highlightKeywords: normalizeConfigStringList(source.highlightKeywords, 24),
    outlineMode,
    linkify: source.linkify !== false,
    ...(outlineMode === 'auto' ? {} : { showOutline: outlineMode === 'always' }),
  }
}

/**
 * 阅读字号与行距档位对应的 CSS 类。样式在 apple-tokens.css 里把它们翻译成阅读变量，正文、原文降级视图
 * 与代码块都读同一组变量，因此一个类名就能整体换档，不必逐个元素改字号。
 */
export function readerTypographyClassNames(value?: DisplayReaderConfig | null) {
  return [
    value?.fontScale ? `reader-font-${value.fontScale}` : '',
    value?.lineHeight ? `reader-line-${value.lineHeight}` : '',
  ].filter(Boolean)
}

export function displayOutlineMode(value?: DisplayReaderConfig | null): DisplayOutlineMode {
  if (value?.outlineMode === 'always' || value?.outlineMode === 'off') return value.outlineMode
  if (value?.outlineMode === 'auto') return 'auto'
  if (value?.showOutline === true) return 'always'
  if (value?.showOutline === false) return 'off'
  return 'auto'
}

export function normalizeMarkdownConfig(value: unknown, migrateLegacyDefault = false): Required<DisplayMarkdownConfig> {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Partial<DisplayMarkdownConfig>
    : {}
  const configuredRenderChars = Math.floor(safeNumber(source.maxRenderChars) ?? DEFAULT_MARKDOWN_RENDER_CHARS)
  // v4/v5 的历史默认值随配置升级自动放宽，用户显式设置的其他上限保持不变。
  const maxRenderChars = migrateLegacyDefault && (configuredRenderChars === 30000 || configuredRenderChars === 500000)
    ? DEFAULT_MARKDOWN_RENDER_CHARS
    : configuredRenderChars
  const maxHighlightChars = Math.floor(safeNumber(source.maxHighlightChars) ?? DEFAULT_MARKDOWN_CODE_HIGHLIGHT_CHARS)
  return {
    enabled: source.enabled !== false,
    autoDetect: source.autoDetect !== false,
    renderMermaid: source.renderMermaid !== false,
    maxRenderChars: Math.max(1000, Math.min(DEFAULT_MARKDOWN_RENDER_CHARS, maxRenderChars)),
    highlightCode: source.highlightCode !== false,
    showLineNumbers: source.showLineNumbers === true,
    showCodeHeader: source.showCodeHeader !== false,
    maxHighlightChars: Math.max(500, Math.min(100000, maxHighlightChars)),
    linkify: source.linkify !== false,
  }
}

export function richTextPreviewMarkdownConfig(value?: DisplayMarkdownConfig | null) {
  const markdown = normalizeMarkdownConfig(value)
  return {
    ...markdown,
    enabled: true,
    autoDetect: true,
  }
}

export function forcedMarkdownDisplayConfig(value?: DisplayMarkdownConfig | null) {
  const markdown = normalizeMarkdownConfig(value)
  return { ...markdown, enabled: true, autoDetect: true }
}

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

const CJK_FIRST_CODE = 0x4e00
const CJK_LAST_CODE = 0x9fa5
const STRUCTURAL_PUNCTUATION_CODES = new Set(
  [...'，。；、,.|:：;()[]{}'].map((char) => char.charCodeAt(0)),
)

// JavaScript 正则 \s 的完整字符集，展开成 charCode 判断以避免逐字符跑正则。
function isWhitespaceCode(code: number) {
  return code === 0x20
    || (code >= 0x09 && code <= 0x0d)
    || code === 0xa0
    || code === 0x1680
    || (code >= 0x2000 && code <= 0x200a)
    || code === 0x2028
    || code === 0x2029
    || code === 0x202f
    || code === 0x205f
    || code === 0x3000
    || code === 0xfeff
}

/**
 * 中文注释：结构指标原本由 4 次 match(/g) 全量扫描 + 1 次 split(/\s+/) 得出，每次都要为「每一个命中」
 * 分配字符串并组成数组，只为读取 .length。200KB 中文正文一次就会产生十万级的临时字符串。
 * 这里合并为单趟 charCode 遍历，计数过程零分配；语义与原正则逐条对齐，由
 * displayEngineTextMetrics.test.ts 的差分用例保证等价。
 */
export function scanTextMetrics(text: string) {
  let tokenCount = 0
  let cjkCount = 0
  let punctuationCount = 0
  let tabCount = 0
  let longSpaceCount = 0
  let inToken = false
  let inlineSpaceRun = 0
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code >= CJK_FIRST_CODE && code <= CJK_LAST_CODE) cjkCount += 1
    if (STRUCTURAL_PUNCTUATION_CODES.has(code)) punctuationCount += 1
    if (code === 0x09) tabCount += 1
    const whitespace = isWhitespaceCode(code)
    // token 数等于「非空白极大连续段」的个数，与 split(/\s+/).filter(Boolean).length 一致。
    if (whitespace) {
      inToken = false
    } else if (!inToken) {
      inToken = true
      tokenCount += 1
    }
    // [^\S\r\n]{2,} 统计的是「不含换行的空白」连续 2 个及以上的极大段落数。
    if (whitespace && code !== 0x0a && code !== 0x0d) {
      inlineSpaceRun += 1
      if (inlineSpaceRun === 2) longSpaceCount += 1
    } else {
      inlineSpaceRun = 0
    }
  }
  return { tokenCount, cjkCount, punctuationCount, tabCount, longSpaceCount }
}

function analyzeText(text: string): TextMetrics {
  const fullText = normalizeLineBreaks(text).trim()
  // Bound structural analysis memory while preserving the complete raw text for viewing and export.
  const normalized = fullText.slice(0, DISPLAY_ANALYSIS_MAX_CHARS)
  const lines = normalized.split('\n').map((line) => line.trim()).filter(Boolean)
  const charCount = fullText.length
  const { tokenCount, cjkCount, punctuationCount, tabCount, longSpaceCount } = scanTextMetrics(normalized)
  const analyzedCharCount = normalized.length

  return {
    normalized,
    lines,
    charCount,
    lineCount: fullText.length === normalized.length ? lines.length : countMeaningfulTextLines(fullText),
    tokenCount,
    tabCount,
    longSpaceCount,
    cjkRatio: analyzedCharCount ? cjkCount / analyzedCharCount : 0,
    punctuationRatio: analyzedCharCount ? punctuationCount / analyzedCharCount : 0,
    codeLike: isCodeLike(normalized, lines),
    tableLike: isTableLike(normalized, lines, tabCount, longSpaceCount),
  }
}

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
  if (
    isStandaloneMermaidSource(metrics.normalized) ||
    isStandaloneFencedCodeBlock(metrics.normalized) ||
    isFencedCodeDominant(metrics.normalized)
  ) return 'code'
  // Markdown 文稿中的代码或 Mermaid 是正文组成部分，不能据此把整篇文章标记为代码。
  if (hasMermaidSignal(metrics.normalized) || hasFencedCodeBlock(metrics.normalized)) return 'longText'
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
    fields.some((field) => config.actionWords.some((word) => field.includes(word))) ||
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

function extractDisplayFields(
  text: string,
  kind: DisplayKind,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
): DisplayField[] {
  if (!text.trim()) return []
  // 图文正文经常包含 Markdown 标记；拆成字段会破坏完整阅读并把标记误显示为内容。
  if (kind === 'code' || kind === 'longText' || kind === 'plain' || kind === 'media' || kind === 'mixed') return []

  const values =
    kind === 'table'
      ? splitTableFields(text, config)
      : splitLikelyFields(text, config)

  return values.map((value, index) => {
    const mapping = config.fieldMappings.find((item) => item.index === index)
    if (mapping?.visible === false) return null
    const keyValue = keyValueField(value)
    return {
      label: keyValue?.label ?? inferFieldLabel(value, index, values, config),
      value: clampFieldValue(keyValue?.value ?? value, mapping?.maxLines),
      confidence: inferFieldConfidence(value, index, values, kind, config),
    }
  }).filter((field): field is DisplayField => Boolean(field)).slice(0, 8)
}

function displayTitle(
  explicitTitle: string,
  text: string,
  kind: DisplayKind,
  fields: DisplayField[],
  config: Required<MaterialGroupDisplayConfig>,
  itemType: MaterialItemType = 'text',
  assetCount = 0,
) {
  const titleText = (value: string) => kind === 'mixed' || kind === 'longText'
    ? readableMarkdownTitle(value)
    : value
  const templatedTitle = renderDisplayTemplate(config.templates.title, {
    index: '',
    title: explicitTitle,
    rawText: text,
    fields,
    kind,
  })
  if (templatedTitle) return clampText(titleText(templatedTitle), 120)
  if (explicitTitle) return clampText(titleText(explicitTitle), 120)
  if (kind === 'media') return assetCount > 1 || itemType === 'gallery' ? `图片组 ${assetCount} 张` : '图片素材'
  if (kind === 'structured' || kind === 'table') {
    const id = fields.find((field) => field.label === '编号')?.value
    const module = fields.find((field) => field.label === '模块')?.value
    if (id && module) return clampText(`${id} ${module}`, 120)
    if (module) return clampText(module, 120)
  }

  const firstLine = firstMeaningfulLine(text)
  return clampText(titleText(firstLine) || '未命名素材', kind === 'plain' ? 120 : 100)
}

function displayBody(text: string, title: string, kind: DisplayKind, duplicateBody: boolean) {
  void title
  void kind
  void duplicateBody
  // 标题、字段和摘要都是展示派生值，正文必须保留完整原始文本。
  return text
}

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
      .filter((field) => field.label !== '编号' && field.label !== '模块')
      .map((field) => field.value)
      .slice(0, 3)
    return clampText(useful.join(' · '), 140)
  }
  const summary = firstMeaningfulLine(body || text)
  return clampText(kind === 'mixed' ? readableMarkdownTitle(summary) : summary, 140)
}

function displaySubtitle(kind: DisplayKind, metrics: TextMetrics, assetCount: number) {
  const parts = [kindLabel(kind)]
  if (metrics.charCount) parts.push(`${metrics.lineCount || 1} 行 / ${metrics.charCount} 字符`)
  if (assetCount) parts.push(`${assetCount} 张图片`)
  return parts.join(' · ')
}

function displayComplexity(kind: DisplayKind, metrics: TextMetrics, fieldCount: number, assetCount: number) {
  const kindWeight = kind === 'plain' ? 1 : kind === 'structured' || kind === 'table' ? 2 : 3
  return Math.min(
    10,
    kindWeight + Math.ceil(metrics.charCount / 180) + Math.ceil(fieldCount / 4) + Math.ceil(assetCount / 4),
  )
}

function scoreDisplayQuality(input: {
  title: string
  body: string
  rawText: string
  kind: DisplayKind
  fields: DisplayField[]
  duplicateBody: boolean
  complexity: number
}): DisplayQuality {
  const usesCompleteReader = input.kind === 'code' ||
    input.kind === 'longText' ||
    input.kind === 'mixed' ||
    shouldRenderMarkdownDisplay(input.rawText, input.kind)
  const titleTooLong = input.title.length > 90
  const bodyTooLong = !usesCompleteReader && input.body.length > 260
  const lowStructureConfidence =
    (input.kind === 'structured' || input.kind === 'table') &&
    input.fields.length > 0 &&
    input.fields.reduce((total, field) => total + field.confidence, 0) / input.fields.length < 0.55
  const overflowRisk = !usesCompleteReader && (input.rawText.length > 420 || input.complexity >= 7)
  const tooNarrow = !usesCompleteReader && input.rawText.length > 180 && input.fields.length < 2
  // 可滚动阅读器完整展示正文；只有非阅读器的长正文才保留卡片裁剪风险。
  const importantTextClipped = !usesCompleteReader && bodyTooLong && input.fields.length === 0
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

function displayConfidence(kind: DisplayKind, fields: DisplayField[], quality: DisplayQuality) {
  if (kind === 'missing') return 0
  const fieldConfidence = fields.length
    ? fields.reduce((total, field) => total + field.confidence, 0) / fields.length
    : kind === 'structured' || kind === 'table'
      ? 0.55
      : 0.82
  const qualityConfidence = quality.score / 100
  return Math.max(0, Math.min(1, (fieldConfidence * 0.55) + (qualityConfidence * 0.45)))
}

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

function isDuplicateBody(title: string, text: string, kind: DisplayKind) {
  if (!title || !text.trim()) return false
  if (kind === 'structured') return true
  if (kind === 'code' || kind === 'table') return false
  if (kind === 'longText' || kind === 'mixed') {
    const lines = firstMeaningfulLines(text, 2)
    return lines.length > (kind === 'longText' ? 1 : 0) && isMatchingDisplayTitle(lines[0], title)
  }
  const firstLine = firstMeaningfulLine(text)
  return isMatchingDisplayTitle(firstLine, title) || textSimilarity(title, text) > 0.72
}

function isMatchingDisplayTitle(left: unknown, right: unknown) {
  const normalizedTitle = (value: unknown) => normalizeInline(readableMarkdownTitle(safeText(value))).replace(/\s+/g, '')
  const normalizedLeft = normalizedTitle(left)
  return Boolean(normalizedLeft) && normalizedLeft === normalizedTitle(right)
}

function splitTableFields(
  text: string,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
) {
  const configured = splitConfiguredFields(text, config)
  if (configured.length) return configured

  const lines = normalizeLineBreaks(text).split('\n').map((line) => line.trim()).filter(Boolean)
  const firstDataLine = lines.find((line) => !/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line)) ?? ''
  if (firstDataLine.includes('\t')) return compactParts(firstDataLine.split('\t'))
  if (firstDataLine.includes('|')) return compactParts(firstDataLine.split('|'))
  if (firstDataLine.includes(',')) return compactParts(firstDataLine.split(','))
  return compactParts(firstDataLine.split(/[^\S\r\n]{2,}/))
}

function splitLikelyFields(
  text: string,
  config: Required<MaterialGroupDisplayConfig> = normalizeDisplayConfig(),
) {
  const configured = splitConfiguredFields(text, config)
  if (configured.length) return configured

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
    return normalizeLineBreaks(normalized).split('\n').map((line) => normalizeInline(line)).filter(Boolean)
  }
  if (source.type === 'separator') return splitSeparatorFields(normalized, source)
  return []
}

function splitJsonFields(text: string, config: Required<MaterialGroupDisplayConfig>) {
  try {
    const parsed = JSON.parse(text) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
    const source = parsed as Record<string, unknown>
    if (config.fieldMappings.length) {
      return config.fieldMappings
        .map((mapping) => source[mapping.sourceKey || mapping.label || mapping.role || ''])
        .map((value) => normalizeInline(formatFieldSourceValue(value)))
        .filter(Boolean)
    }
    return Object.values(source).map((value) => normalizeInline(formatFieldSourceValue(value))).filter(Boolean)
  } catch {
    return []
  }
}

function splitRegexFields(text: string, config: Required<MaterialGroupDisplayConfig>) {
  if (!config.fieldSource.pattern) return []
  if (!isSafeRegexPattern(config.fieldSource.pattern, DISPLAY_REGEX_MAX_PATTERN_CHARS)) return []
  try {
    const pattern = new RegExp(config.fieldSource.pattern, 's')
    const match = pattern.exec(text.slice(0, DISPLAY_REGEX_MAX_INPUT_CHARS))
    if (!match) return []
    if (config.fieldMappings.length) {
      return config.fieldMappings
        .map((mapping) => {
          if (mapping.sourceKey && match.groups?.[mapping.sourceKey]) return match.groups[mapping.sourceKey]
          return match[mapping.index + 1]
        })
        .map((value) => normalizeInline(value))
        .filter(Boolean)
    }
    return match.slice(1).map((value) => normalizeInline(value)).filter(Boolean)
  } catch {
    return []
  }
}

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

function clampFieldValue(value: string, maxLines?: number) {
  if (!maxLines) return value
  return normalizeLineBreaks(value).split('\n').slice(0, maxLines).join('\n').trim()
}

function isKeyValueLine(line: string) {
  return /^[^:=：]{1,18}\s*[:：=]\s*\S/.test(line.trim())
}

function keyValueField(value: string) {
  const match = value.match(/^([^:=：]{1,18})\s*[:：=]\s*(.+)$/)
  if (!match) return null
  return {
    label: normalizeInline(match[1]),
    value: normalizeInline(match[2]),
  }
}

function isQuestionAnswerBlock(lines: string[]) {
  if (lines.length < 2) return false
  const firstLines = lines.slice(0, 4).join('\n')
  return /(^|\n)\s*(问题|问|Q)[:：]/i.test(firstLines) && /(^|\n)\s*(答案|答|A)[:：]/i.test(firstLines)
}

function mergeShortFieldParts(parts: string[], config: Required<MaterialGroupDisplayConfig>) {
  const result: string[] = []
  for (const part of parts) {
    const previous = result[result.length - 1]
    if (
      previous &&
      previous.length <= 2 &&
      part.length <= 4 &&
      !/^\d+/.test(previous) &&
      !config.actionWords.some((word) => part.includes(word))
    ) {
      result[result.length - 1] = `${previous} ${part}`
    } else {
      result.push(part)
    }
  }
  return result
}

function inferFieldLabel(
  value: string,
  index: number,
  values: string[],
  config: Required<MaterialGroupDisplayConfig>,
) {
  const keyValue = keyValueField(value)
  if (keyValue?.label) return keyValue.label
  const mappedLabel = config.fieldMappings.find((mapping) => mapping.index === index)?.label
  if (mappedLabel) return mappedLabel
  const configuredLabel = config.fieldLabels[index]
  if (configuredLabel) return configuredLabel
  if (/^\d+([.、-]\d+)*$/.test(value)) return '编号'
  if (index === 0 && /^\d+/.test(value)) return '编号'
  if (index <= 1 && value.length <= 12 && !config.actionWords.some((word) => value.includes(word))) return '模块'
  if (config.actionWords.some((word) => value.includes(word))) return '动作'
  if (config.resultWords.some((word) => value.includes(word))) return value.includes('支撑') ? '价值' : '结果'
  if (index === values.length - 1) return '结果'
  return index <= 3 ? '对象' : `字段 ${index + 1}`
}

function inferFieldConfidence(
  value: string,
  index: number,
  values: string[],
  kind: DisplayKind,
  config: Required<MaterialGroupDisplayConfig>,
) {
  if (keyValueField(value)) return 0.86
  if (config.fieldMappings.some((mapping) => mapping.index === index)) return 0.94
  if (config.fieldLabels[index]) return 0.9
  if (/^\d+([.、-]\d+)*$/.test(value)) return 0.95
  if (config.actionWords.some((word) => value.includes(word))) return 0.82
  if (config.resultWords.some((word) => value.includes(word))) return 0.78
  if (index <= 1 && value.length <= 12) return 0.72
  if (kind === 'table' && values.length >= 3) return 0.68
  return 0.52
}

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
    lines.some((line) => /^\[?\d{4}-\d{2}-\d{2}/.test(line) && /\b(INFO|WARN|ERROR|DEBUG)\b/i.test(line)) ||
    lines.some((line) => /[{}()[\];]|=>|<\/?[a-z][\s>]/i.test(line)) && lines.length > 1
}

function exceedsAutomaticMarkdownBudget(text: string) {
  if (text.length > DEFAULT_MARKDOWN_AUTO_RENDER_CHARS) return true
  // 大量块级、行内公式、表格单元格或 HTML 标记都会放大渲染节点；达到上限后先展示无损原文。
  return exceedsPatternMatches(text, /(^|\n)[ \t]{0,3}(?:#{1,6}[ \t]+|>[ \t]+|(?:[-*+]|\d+[.)])[ \t]+|(?:`{3,}|~{3,})|\|)|(?:\$\$|\\\[|!\[|\]\(|\*\*|__|~~)/g, 2000) ||
    exceedsPatternMatches(text, /^[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*(?:mermaid|mmd)\b/gim, 24) ||
    exceedsPatternMatches(text, /^[ \t]*(?:\$\$|\\\[)[ \t]*$/gm, 256) ||
    exceedsPatternMatches(text, /(?<!\\)\$(?!\$)/g, 1024) ||
    exceedsPatternMatches(text, /\|/g, 4000) ||
    exceedsPatternMatches(text, /<\/?[A-Za-z][^>\n]{0,500}>/g, 1000)
}

function exceedsMarkdownAbsoluteNodeBudget(text: string) {
  // 手动排版可放宽自动预算，但仍禁止会一次生成数万 DOM 节点的输入。
  return exceedsPatternMatches(text, /(^|\n)[ \t]{0,3}(?:#{1,6}[ \t]+|>[ \t]+|(?:[-*+]|\d+[.)])[ \t]+|(?:`{3,}|~{3,})|\|)|(?:\$\$|\\\[|!\[|\]\(|\*\*|__|~~)/g, 12000) ||
    exceedsPatternMatches(text, /\n/g, 12000) ||
    exceedsPatternMatches(text, /[$`*_]/g, 12000) ||
    exceedsPatternMatches(text, /\|/g, 20000) ||
    exceedsPatternMatches(text, /<\/?[A-Za-z][^>\n]{0,500}>/g, 5000)
}

function markdownSignalSample(text: string) {
  if (text.length <= MARKDOWN_SIGNAL_SAMPLE_CHARS * 2) return text
  return `${text.slice(0, MARKDOWN_SIGNAL_SAMPLE_CHARS)}\n${text.slice(-MARKDOWN_SIGNAL_SAMPLE_CHARS)}`
}

function exceedsMarkdownMathHardBudget(text: string, maxExpressions = MARKDOWN_MATH_EXPRESSION_MAX_COUNT) {
  let delimiterLength = 0
  let expressionStart = 0
  let expressionCount = 0
  let totalExpressionChars = 0
  const exceedsExpressionBudget = (expressionChars: number) => {
    expressionCount += 1
    if (expressionCount > maxExpressions) return true
    if (expressionChars > MARKDOWN_MATH_EXPRESSION_MAX_CHARS) return true
    totalExpressionChars += Math.max(0, expressionChars)
    return totalExpressionChars > MARKDOWN_MATH_TOTAL_MAX_CHARS
  }
  for (let index = text.indexOf('$'); index >= 0; index = text.indexOf('$', index + 1)) {
    let slashCount = 0
    for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) slashCount += 1
    if (slashCount % 2) continue
    const currentDelimiterLength = text[index + 1] === '$' ? 2 : 1
    if (!delimiterLength) {
      delimiterLength = currentDelimiterLength
      expressionStart = index + currentDelimiterLength
    } else if (delimiterLength === currentDelimiterLength) {
      const expressionChars = index - expressionStart
      if (exceedsExpressionBudget(expressionChars)) return true
      delimiterLength = 0
    }
    if (currentDelimiterLength === 2) index += 1
  }
  for (const [open, close] of [['\\(', '\\)'], ['\\[', '\\]']] as const) {
    let cursor = 0
    while (cursor < text.length) {
      const start = findUnescapedMathDelimiter(text, open, cursor)
      if (start < 0) break
      const end = findUnescapedMathDelimiter(text, close, start + open.length)
      if (end < 0) break
      if (exceedsExpressionBudget(end - start - open.length)) return true
      cursor = end + close.length
    }
  }
  return false
}

function findUnescapedMathDelimiter(text: string, delimiter: string, fromIndex: number) {
  let index = text.indexOf(delimiter, fromIndex)
  while (index >= 0) {
    let slashCount = 0
    for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) slashCount += 1
    if (slashCount % 2 === 0) return index
    index = text.indexOf(delimiter, index + delimiter.length)
  }
  return -1
}

function exceedsPatternMatches(text: string, pattern: RegExp, limit: number) {
  let count = 0
  while (pattern.exec(text)) {
    count += 1
    if (count > limit) return true
  }
  return false
}

function hasFencedCodeBlock(text: string) {
  return Boolean(fencedCodeBlockRange(text))
}

function isStandaloneFencedCodeBlock(text: string) {
  const range = fencedCodeBlockRange(text)
  return Boolean(range && !text.slice(0, range.start).trim() && !text.slice(range.end).trim())
}

function isFencedCodeDominant(text: string) {
  const range = fencedCodeBlockRange(text)
  if (!range || text.length < 500) return false
  return (range.end - range.start) / text.length >= 0.8
}

function fencedCodeBlockRange(text: string) {
  const fenceLines = /^[ \t]{0,3}(`{3,}|~{3,})([^\r\n]*)\r?$/gm
  let opening: { marker: string; length: number; start: number } | null = null
  let match: RegExpExecArray | null
  while ((match = fenceLines.exec(text))) {
    const fence = match[1] ?? ''
    const suffix = match[2] ?? ''
    if (!opening) {
      // CommonMark 不允许反引号围栏的信息字符串继续包含反引号。
      if (fence[0] === '`' && suffix.includes('`')) continue
      opening = { marker: fence[0] ?? '', length: fence.length, start: match.index }
      continue
    }
    if (fence[0] === opening.marker && fence.length >= opening.length && !suffix.trim()) {
      return { start: opening.start, end: fenceLines.lastIndex }
    }
  }
  return null
}

function hasMarkdownSignal(text: string) {
  return hasFencedCodeBlock(text) ||
    /(^|\n)\s{0,3}#{1,6}\s+\S/.test(text) ||
    /(^|\n)\s{0,3}>\s+\S/.test(text) ||
    /(^|\n)\s{0,3}(?:[-*+]|\d+[.)])\s+\S/.test(text) ||
    /(^|\n)\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*(?=\n|$)/.test(text) ||
    /(^|\n)\s*\|.+\|\s*\n\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?/.test(text) ||
    /!?\[[^\]\n]{0,160}\]\((?:https?:\/\/|mailto:|\/|\.\/|\.\.\/)[^)]+\)/i.test(text) ||
    /(?:\*\*|__|~~)[^\n]+?(?:\*\*|__|~~)/.test(text) ||
    /<(?:audio|details|img|mark|sub|summary|sup|table|video)\b/i.test(text) ||
    hasChineseOutlineSignal(text) ||
    hasStructuredDocumentSignal(text)
}

function isTableLike(text: string, lines: string[], tabCount: number, longSpaceCount: number) {
  if (tabCount >= 1) return true
  if (lines.length >= 2 && lines[0]?.includes('|') && /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(lines[1] ?? '')) {
    return true
  }
  if (longSpaceCount >= 2) return true
  const csvColumns = compactParts(firstMeaningfulLine(text).split(',')).length
  return csvColumns >= 4
}

function textSimilarity(left: string, right: string) {
  const normalizedLeft = normalizeInline(left)
  const normalizedRight = normalizeInline(right)
  if (!normalizedLeft || !normalizedRight) return 0
  if (normalizedRight.includes(normalizedLeft) && normalizedLeft.length / normalizedRight.length > 0.62) return 0.8

  const leftTokens = new Set(normalizedLeft.split(/\s+/).filter(Boolean))
  const rightTokens = new Set(normalizedRight.split(/\s+/).filter(Boolean))
  if (!leftTokens.size || !rightTokens.size) return 0
  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length
  return intersection / Math.max(leftTokens.size, rightTokens.size)
}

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

function firstMeaningfulLine(text: unknown) {
  return firstMeaningfulLines(text, 1)[0] ?? ''
}

function firstMeaningfulLines(text: unknown, limit: number) {
  const normalized = normalizeLineBreaks(text)
  const lines: string[] = []
  let start = 0
  while (start <= normalized.length && lines.length < limit) {
    const end = normalized.indexOf('\n', start)
    const line = normalized.slice(start, end < 0 ? normalized.length : end).trim()
    if (line) lines.push(line)
    if (end < 0) break
    start = end + 1
  }
  return lines
}

function countMeaningfulTextLines(text: string) {
  if (!text) return 0
  let count = 0
  let start = 0
  while (start <= text.length) {
    const end = text.indexOf('\n', start)
    if (text.slice(start, end < 0 ? text.length : end).trim()) count += 1
    if (end < 0) break
    start = end + 1
  }
  return count
}

function normalizeLineBreaks(text: unknown) {
  return safeText(text).replace(/\r\n|\r/g, '\n')
}

function normalizeInline(text: unknown) {
  return normalizeLineBreaks(text).replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim()
}

function normalizeConfigText(value: unknown) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return normalizeInline(value)
  }
  return ''
}

function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}

function isDisplayRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function safeRecordValue<T = unknown>(value: unknown, key: string): T | undefined {
  if (!isDisplayRecord(value)) return undefined
  try {
    return value[key] as T | undefined
  } catch {
    return undefined
  }
}

function compactParts(parts: string[]) {
  return parts.map((part) => normalizeInline(part)).filter(Boolean)
}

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
  const fieldMap = new Map(context.fields.map((field) => [normalizeInline(field.label), field.value]))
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

function clampText(text: string, maxLength: number) {
  const normalized = normalizeInline(text)
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized
}
