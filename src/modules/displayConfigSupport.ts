import {
  normalizeDisplayConfig,
  type DisplayFieldMapping,
  type MaterialGroupDisplayConfig,
} from '../displayEngine'

export type DisplayConfigIssue = {
  level: 'warning' | 'error'
  message: string
}

export type DisplayConfigSuggestionAction =
  | 'set_table_mode'
  | 'set_field_mapping'
  | 'enable_reader'
  | 'enable_raw_fallback'
  | 'enable_diagnostics'

export type DisplayConfigSuggestion = {
  code: string
  level: 'info' | 'warning'
  title: string
  message: string
  action?: DisplayConfigSuggestionAction
}

export type DisplayConfigFeedback = {
  observationWindowDays: number
  totalCount: number
  feedbackCount: number
  expandCount: number
  copyCount: number
  lowQualityCount: number
  averageScore: number
  topPreferredMode: string | null
  topKind: string | null
  topRiskFlags: Array<{ flag: string; count: number }>
  suggestions: DisplayConfigSuggestion[]
}

export function splitDisplayConfigList(value: string) {
  return safeText(value)
    .split(/[\n,，、;；|]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function validateDisplayConfigDraft(config: MaterialGroupDisplayConfig): DisplayConfigIssue[] {
  const source = config && typeof config === 'object' ? config : {} as MaterialGroupDisplayConfig
  const issues: DisplayConfigIssue[] = []
  const mappings = normalizeEditableFieldMappings(source.fieldMappings)
  const fieldLabels = displayConfigStringList(source.fieldLabels, 40)
  const labels = [...fieldLabels, ...mappings.map((mapping) => mapping.label)].filter(Boolean)
  const duplicateIndexes = repeatedValues(mappings.map((mapping) => String(mapping.index)))
  const duplicateLabels = repeatedValues(labels)
  const templates = [source.templates?.title, source.templates?.summary, source.templates?.copy].map(safeText).filter(Boolean)
  const placeholders = templates.flatMap(templatePlaceholders)
  const knownPlaceholders = new Set(['index', 'title', 'rawText', 'kind', '序号', '标题', '原文', '类型', ...labels])
  const fieldSource = source.fieldSource && typeof source.fieldSource === 'object' ? source.fieldSource : {}

  if (source.defaultMode === 'raw' && (mappings.length || templates.length || fieldLabels.length)) {
    issues.push({ level: 'warning', message: '默认原文模式会弱化字段映射和模板效果，只有复制模板仍会生效。' })
  }
  if (source.defaultMode === 'table' && !mappings.length && !fieldLabels.length) {
    issues.push({ level: 'warning', message: '表格模式建议配置字段标签或字段映射，否则只能按自动分列兜底。' })
  }
  if (duplicateIndexes.length) {
    issues.push({ level: 'warning', message: `字段映射存在重复列：${duplicateIndexes.join('、')}。` })
  }
  if (duplicateLabels.length) {
    issues.push({ level: 'warning', message: `字段标签重复：${duplicateLabels.join('、')}。` })
  }
  const unknownPlaceholders = uniqueValues(placeholders.filter((name) => !knownPlaceholders.has(name)))
  if (unknownPlaceholders.length) {
    issues.push({ level: 'warning', message: `模板占位符未匹配字段：${unknownPlaceholders.join('、')}。` })
  }
  if (source.algorithmVariant === 'next' && source.featureFlags?.safeRenderer === false) {
    issues.push({ level: 'warning', message: '灰度算法建议保持安全渲染兜底开启，便于单条异常时回退原文。' })
  }
  if (source.markdown?.renderMermaid !== false && source.featureFlags?.safeRenderer === false) {
    issues.push({ level: 'warning', message: 'Mermaid 流程图建议保持安全渲染兜底开启，便于失败时回退原文。' })
  }
  if (fieldSource.type === 'regex' && !safeText(fieldSource.pattern).trim()) {
    issues.push({ level: 'warning', message: '正则字段来源需要填写捕获表达式，否则会退回自动识别。' })
  }
  if (fieldSource.type === 'separator' && fieldSource.separator === 'custom' && !safeText(fieldSource.customSeparator).trim()) {
    issues.push({ level: 'warning', message: '自定义分隔符为空时会退回自动分隔。' })
  }
  if (source.forceRawWhenLowConfidence === false && source.defaultMode !== 'raw') {
    issues.push({ level: 'warning', message: '低置信度原文兜底关闭后，复杂内容可能需要手动查看原文。' })
  }
  return issues
}

export function templatePlaceholders(template: string) {
  const names: string[] = []
  const pattern = /\{\{\s*([^{}\s]+)\s*\}\}/g
  let match = pattern.exec(safeText(template))
  while (match) {
    names.push(match[1])
    match = pattern.exec(template)
  }
  return names
}

export function repeatedValues(values: string[]) {
  const counts = new Map<string, number>()
  const sourceValues = Array.isArray(values) ? values : []
  sourceValues.map((value) => safeText(value).trim()).filter(Boolean).forEach((value) => {
    counts.set(value, (counts.get(value) ?? 0) + 1)
  })
  return [...counts.entries()].filter(([, count]) => count > 1).map(([value]) => value)
}

export function uniqueValues(values: string[]) {
  const sourceValues = Array.isArray(values) ? values : []
  return [...new Set(sourceValues.map(safeText).filter(Boolean))]
}

export function parseFieldMappings(value: string): DisplayFieldMapping[] {
  const mappings: DisplayFieldMapping[] = []
  for (const entry of safeText(value).split(/[\n,，、;；|]/)) {
    const parts = entry.trim().split(/[:：=]/).map((part) => part.trim()).filter(Boolean)
    if (parts.length < 2) continue
    const index = Number(parts[0])
    if (!Number.isInteger(index)) continue
    const visible = parts[3] === 'hide' ? false : undefined
    const maxLines = Number(parts[4])
    mappings.push({
      index,
      label: parts[1],
      role: displayFieldRole(parts[2]),
      sourceKey: parts[3] && parts[3] !== 'hide' ? parts[3] : undefined,
      visible,
      maxLines: Number.isInteger(maxLines) && maxLines > 0 ? maxLines : undefined,
    })
    if (mappings.length >= 24) break
  }
  return mappings
}

export function formatFieldMappings(value: MaterialGroupDisplayConfig['fieldMappings']) {
  const mappings = Array.isArray(value) ? value : []
  return mappings.map((mapping) => {
    const source = mapping && typeof mapping === 'object' ? mapping : {} as DisplayFieldMapping
    return [
      source.index,
      source.label,
      source.role,
      source.visible === false ? 'hide' : source.sourceKey,
      source.maxLines,
    ].filter((item) => item !== undefined && item !== '').join(':')
  }).join('，')
}

export function displayFieldRole(value: string | undefined): DisplayFieldMapping['role'] {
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

export function displayFieldSourceDetail(config: MaterialGroupDisplayConfig) {
  const sourceConfig = config && typeof config === 'object' ? config : {} as MaterialGroupDisplayConfig
  const source = sourceConfig.fieldSource && typeof sourceConfig.fieldSource === 'object' ? sourceConfig.fieldSource : {}
  return source.type === 'regex' ? safeText(source.pattern) : safeText(source.customSeparator)
}

export function updateDisplayFieldSourceDetail(config: MaterialGroupDisplayConfig, value: string): MaterialGroupDisplayConfig {
  const editable = editableDisplayConfig(config)
  const type = editable.fieldSource?.type ?? 'auto'
  const detail = safeText(value)
  return {
    ...editable,
    fieldSource: {
      ...editable.fieldSource,
      pattern: type === 'regex' ? detail : editable.fieldSource?.pattern ?? '',
      customSeparator: type === 'regex' ? editable.fieldSource?.customSeparator ?? '' : detail,
    },
  }
}

export function editableDisplayConfig(config: MaterialGroupDisplayConfig | null | undefined): MaterialGroupDisplayConfig {
  const source = config && typeof config === 'object' ? config : undefined
  const base = normalizeDisplayConfig({
    version: source?.version,
    presetId: source?.presetId,
    defaultMode: source?.defaultMode,
    preferReaderForLongText: source?.preferReaderForLongText,
    forceRawWhenLowConfidence: source?.forceRawWhenLowConfidence,
    actionWords: [],
    resultWords: [],
    fieldLabels: [],
    fieldMappings: [],
    fieldSource: source?.fieldSource,
    templates: source?.templates,
    reader: source?.reader,
    markdown: source?.markdown,
    featureFlags: source?.featureFlags,
  })
  return {
    version: base.version,
    presetId: base.presetId,
    defaultMode: base.defaultMode,
    preferReaderForLongText: base.preferReaderForLongText,
    forceRawWhenLowConfidence: base.forceRawWhenLowConfidence,
    actionWords: displayConfigStringList(source?.actionWords, 80),
    resultWords: displayConfigStringList(source?.resultWords, 80),
    fieldLabels: displayConfigStringList(source?.fieldLabels, 12),
    fieldMappings: normalizeEditableFieldMappings(source?.fieldMappings),
    fieldSource: base.fieldSource,
    templates: {
      title: safeText(source?.templates?.title),
      summary: safeText(source?.templates?.summary),
      copy: safeText(source?.templates?.copy),
    },
    reader: {
      fontScale: base.reader.fontScale,
      lineHeight: base.reader.lineHeight,
      highlightKeywords: displayConfigStringList(source?.reader?.highlightKeywords, 24),
      outlineMode: base.reader.outlineMode,
      linkify: source?.reader?.linkify !== false,
      ...(base.reader.outlineMode === 'auto' ? {} : { showOutline: base.reader.outlineMode === 'always' }),
    },
    markdown: {
      enabled: source?.markdown?.enabled !== false,
      autoDetect: source?.markdown?.autoDetect !== false,
      renderMermaid: source?.markdown?.renderMermaid !== false,
      maxRenderChars: base.markdown.maxRenderChars,
      highlightCode: source?.markdown?.highlightCode !== false,
      showLineNumbers: source?.markdown?.showLineNumbers !== false,
      showCodeHeader: source?.markdown?.showCodeHeader !== false,
      maxHighlightChars: base.markdown.maxHighlightChars,
    },
    featureFlags: {
      diagnostics: Boolean(source?.featureFlags?.diagnostics),
      visualScoring: source?.featureFlags?.visualScoring !== false,
      worker: source?.featureFlags?.worker !== false,
      safeRenderer: source?.featureFlags?.safeRenderer !== false,
    },
    algorithmVariant: source?.algorithmVariant === 'next' ? 'next' : 'stable',
  }
}

export function displayConfigStringList(value: unknown, limit: number) {
  if (!Array.isArray(value)) return []
  const safeLimit = Math.max(0, Math.floor(safeNumber(limit) ?? 0))
  return value
    .map((item) => safeText(item).trim())
    .filter(Boolean)
    .slice(0, safeLimit)
}

export function normalizeEditableFieldMappings(value: unknown): DisplayFieldMapping[] {
  if (!Array.isArray(value)) return []
  const mappings: DisplayFieldMapping[] = []
  for (const mapping of value) {
    const source = mapping && typeof mapping === 'object' ? mapping as DisplayFieldMapping : null
    if (!source) continue
    const index = safeNumber(source.index)
    const label = safeText(source.label).trim()
    if (typeof index !== 'number') continue
    if (!Number.isInteger(index) || index < 0 || !label) continue
    const maxLines = safeNumber(source.maxLines)
    const normalized: DisplayFieldMapping = {
      index,
      label,
      role: source.role,
      sourceKey: safeText(source.sourceKey).trim() || undefined,
      visible: source.visible !== false,
    }
    if (typeof maxLines === 'number' && Number.isInteger(maxLines) && maxLines > 0) {
      normalized.maxLines = maxLines
    }
    mappings.push(normalized)
    if (mappings.length >= 24) break
  }
  return mappings
}

function safeNumber(value: unknown) {
  try {
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  } catch {
    return null
  }
}

function safeText(value: unknown) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  return ''
}
