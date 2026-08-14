import type { MaterialGroupDisplayConfig } from '../displayEngine'
import {
  DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG,
  normalizeDocumentImportPreset,
} from '../documentImportPresets'
import type { MaterialGroup } from './appSupport'
import { editableDisplayConfig } from './displayConfigSupport'
import {
  AUTOMATION_TASK_ORDER,
  isEventAutomationTask,
  normalizeAutomationTask,
  type AutomationTaskKind,
  type AutomationTaskPatch,
} from './automationTypes'

export type SceneMaterialSeed = {
  title: string
  text: string
  tags: string[]
}

export type SceneTemplateAutomationRule = {
  kind: AutomationTaskKind
  patch: AutomationTaskPatch
}

export type SceneTemplatePackageConfig = {
  version: 1
  sceneId: string
  material: {
    groupName: string
    structureLabel: string
    recommendedItemTypes: Array<'text' | 'image' | 'gallery' | 'mixed'>
    seedItems: SceneMaterialSeed[]
  }
  random: Record<string, unknown>
  display: MaterialGroupDisplayConfig
  import: Record<string, unknown>
  automation: SceneTemplateAutomationRule[]
}

export type BuiltInSceneTemplatePackage = {
  id: string
  name: string
  description: string
  highlights: string[]
  config: SceneTemplatePackageConfig
}

const DEFAULT_RANDOM_CONFIG: Record<string, unknown> = {
  countRequested: 1,
  allowRepeat: false,
  includeIndex: false,
  outputFormat: 'lines',
  outputTemplate: '{{index}}. {{value}}',
  useMixedGroups: false,
  groupRatios: {},
  randomSeed: '',
  randomWeightMode: 'equal',
  randomFairnessMode: 'balanced',
  randomFairnessConfig: {
    mode: 'balanced',
    cooldownRounds: 1,
    recentPenalty: 0.35,
    pityAfterMisses: 8,
    longMissedBoost: 0.5,
    maxBoost: 3,
  },
  randomTagFilter: '',
  randomTypeFilter: '',
  randomTagQuotaText: '',
  randomTypeQuotaText: '',
  randomGroupQuotas: {},
  recentHistoryExcludeCount: 1,
  excludePreviousResult: true,
  randomExcludeScope: 'both',
  activeMixedGroupIds: [],
}

const DEFAULT_IMPORT_CONFIG: Record<string, unknown> = {
  ...DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG,
  splitOptions: {
    ...DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG.splitOptions,
    mode: 'blank',
    minChars: 1,
  },
}

function sceneConfig(
  sceneId: string,
  groupName: string,
  structureLabel: string,
  seedItems: SceneMaterialSeed[],
  options: {
    itemTypes?: SceneTemplatePackageConfig['material']['recommendedItemTypes']
    random?: Record<string, unknown>
    display?: MaterialGroupDisplayConfig
    importConfig?: Record<string, unknown>
    automation?: SceneTemplateAutomationRule[]
  } = {},
): SceneTemplatePackageConfig {
  return {
    version: 1,
    sceneId,
    material: {
      groupName,
      structureLabel,
      recommendedItemTypes: options.itemTypes ?? ['text'],
      seedItems,
    },
    random: { ...DEFAULT_RANDOM_CONFIG, ...options.random },
    display: options.display ?? { presetId: 'default', defaultMode: 'card' },
    import: { ...DEFAULT_IMPORT_CONFIG, ...options.importConfig },
    automation: options.automation ?? [],
  }
}

export const BUILT_IN_SCENE_TEMPLATE_PACKAGES: BuiltInSceneTemplatePackage[] = [
  {
    id: 'draw-lots',
    name: '抽签',
    description: '为候选项建立公平抽取池，自动避开上一轮结果。',
    highlights: ['候选项结构', '均衡随机', '卡片展示', '历史避重'],
    config: sceneConfig('draw-lots', '抽签候选池', '每条素材代表一个签，可用标签区分轮次或分组。', [
      { title: '1 号签', text: '1 号签', tags: ['抽签', '候选'] },
      { title: '2 号签', text: '2 号签', tags: ['抽签', '候选'] },
      { title: '3 号签', text: '3 号签', tags: ['抽签', '候选'] },
      { title: '4 号签', text: '4 号签', tags: ['抽签', '候选'] },
    ], {
      display: { presetId: 'quote', defaultMode: 'card' },
    }),
  },
  {
    id: 'roll-call',
    name: '点名',
    description: '按人员名单公平轮换，减少短期重复和长期遗漏。',
    highlights: ['人员名单', '冷却轮次', '长期补偿', '单人展示'],
    config: sceneConfig('roll-call', '点名名单', '每条素材是一位成员，标签可记录班级、部门或角色。', [
      { title: '成员 A', text: '成员 A', tags: ['点名', '成员'] },
      { title: '成员 B', text: '成员 B', tags: ['点名', '成员'] },
      { title: '成员 C', text: '成员 C', tags: ['点名', '成员'] },
      { title: '成员 D', text: '成员 D', tags: ['点名', '成员'] },
    ], {
      random: {
        randomFairnessConfig: {
          mode: 'balanced',
          cooldownRounds: 2,
          recentPenalty: 0.2,
          pityAfterMisses: 6,
          longMissedBoost: 0.8,
          maxBoost: 4,
        },
        recentHistoryExcludeCount: 2,
      },
      display: { presetId: 'quote', defaultMode: 'card' },
    }),
  },
  {
    id: 'question-practice',
    name: '题库练习',
    description: '按题目、答案和解析组织内容，随机抽题后优先阅读展示。',
    highlights: ['题目结构', '一次五题', '考试展示', '复习提醒'],
    config: sceneConfig('question-practice', '练习题库', '标题填写题目，正文依次放选项、答案和解析。', [
      { title: '示例题：哪一种做法更利于长期记忆？', text: 'A. 集中重复\nB. 间隔复习\n\n答案：B\n解析：间隔复习能在接近遗忘时强化提取。', tags: ['题库', '示例'] },
      { title: '示例题：抽样前首先应确认什么？', text: 'A. 展示颜色\nB. 候选范围\n\n答案：B\n解析：候选范围决定随机结果是否符合当前任务。', tags: ['题库', '示例'] },
    ], {
      random: { countRequested: 5, recentHistoryExcludeCount: 10 },
      display: { presetId: 'exam', defaultMode: 'auto', preferReaderForLongText: true },
      importConfig: {
        splitOptions: { mode: 'heading', separator: '---', minChars: 10, maxChars: 12000, smartMode: 'balanced', sourceType: 'markdown' },
        titleTemplate: '{文件名}-题目{序号}',
      },
      automation: [{ kind: 'memory_reminder', patch: { intervalMinutes: 60 } }],
    }),
  },
  {
    id: 'daily-reading',
    name: '每日阅读',
    description: '每天抽取一篇长文，使用阅读模式并预设每日自动生成。',
    highlights: ['长文结构', '每日一篇', '阅读模式', '每日自动'],
    config: sceneConfig('daily-reading', '每日阅读', '标题记录文章名，正文保存全文，标签记录来源和主题。', [
      { title: '欢迎使用每日阅读', text: '把待读文章粘贴或导入到这里。系统会每天选择一篇，并优先使用适合长文的阅读展示。', tags: ['每日阅读', '使用说明'] },
      { title: '阅读后的三个问题', text: '1. 作者最重要的观点是什么？\n2. 哪个例子最有说服力？\n3. 我能把哪个观点用于今天？', tags: ['每日阅读', '复盘'] },
    ], {
      display: { presetId: 'longform', defaultMode: 'document', preferReaderForLongText: true, reader: { lineHeight: 'relaxed', outlineMode: 'always' } },
      importConfig: {
        splitOptions: { mode: 'heading', separator: '---', minChars: 100, maxChars: 50000, smartMode: 'conservative', sourceType: 'markdown' },
        titleTemplate: '{文件名}-{序号}',
      },
      automation: [{ kind: 'generate', patch: { intervalMinutes: 1440, generationCount: 1, generationAllowRepeat: false } }],
    }),
  },
  {
    id: 'meeting-agenda',
    name: '会议议题',
    description: '把待讨论事项整理为议题卡，随机或批量生成本次议程。',
    highlights: ['议题卡片', '批量三项', '流程展示', '会前生成'],
    config: sceneConfig('meeting-agenda', '会议议题池', '标题填写议题，正文记录背景、目标、负责人和期望结论。', [
      { title: '进度与阻塞', text: '背景：同步当前进度\n目标：识别阻塞事项\n期望结论：确定负责人和完成时间', tags: ['会议', '进度'] },
      { title: '本周关键决策', text: '背景：汇总需要集体判断的问题\n目标：形成明确选择\n期望结论：记录决策与后续动作', tags: ['会议', '决策'] },
      { title: '风险与资源', text: '背景：检查潜在风险和资源缺口\n目标：提前协调\n期望结论：形成风险应对计划', tags: ['会议', '风险'] },
    ], {
      random: { countRequested: 3, includeIndex: true, outputFormat: 'lines' },
      display: { presetId: 'workflow', defaultMode: 'list', fieldLabels: ['议题', '背景', '目标', '期望结论'] },
      automation: [{ kind: 'generate', patch: { intervalMinutes: 10080, generationCount: 3, generationAllowRepeat: false } }],
    }),
  },
  {
    id: 'menu-choice',
    name: '菜单选择',
    description: '把餐厅或菜品放进候选池，结合标签和公平策略减少选择疲劳。',
    highlights: ['菜品条目', '标签筛选', '避免连吃', '卡片结果'],
    config: sceneConfig('menu-choice', '菜单候选池', '每条素材是一道菜或一家餐厅，标签记录餐别、口味、距离等条件。', [
      { title: '家常套餐', text: '家常套餐\n口味：清淡\n适合：工作日午餐', tags: ['菜单', '午餐', '清淡'] },
      { title: '面食', text: '面食\n口味：咸鲜\n适合：快速用餐', tags: ['菜单', '午餐', '快捷'] },
      { title: '沙拉轻食', text: '沙拉轻食\n口味：清爽\n适合：晚餐', tags: ['菜单', '晚餐', '清淡'] },
      { title: '特色小馆', text: '特色小馆\n口味：丰富\n适合：聚餐', tags: ['菜单', '聚餐'] },
    ], {
      random: { recentHistoryExcludeCount: 3 },
      display: { presetId: 'quote', defaultMode: 'card' },
    }),
  },
  {
    id: 'content-ideas',
    name: '内容灵感',
    description: '按主题、形式和受众积累选题，随机生成下一条创作方向。',
    highlights: ['选题结构', '灵感标签', '均衡抽取', '知识卡片'],
    config: sceneConfig('content-ideas', '内容灵感库', '标题填写选题，正文记录切入角度、受众和期望形式。', [
      { title: '把复杂概念讲给新手', text: '切入角度：从一个常见误区开始\n受众：第一次接触该主题的人\n形式：短文或图解', tags: ['灵感', '科普'] },
      { title: '一个工具的真实使用前后', text: '切入角度：对比使用前后的流程\n受众：正在评估工具的人\n形式：案例复盘', tags: ['灵感', '案例'] },
      { title: '本周最值得复盘的决定', text: '切入角度：决策背景、权衡和结果\n受众：关注工作方法的人\n形式：经验总结', tags: ['灵感', '复盘'] },
    ], {
      display: { presetId: 'knowledge', defaultMode: 'card' },
    }),
  },
  {
    id: 'memory-cards',
    name: '记忆卡片',
    description: '用正面、背面和提示组织卡片，配合随机抽取与复习提醒。',
    highlights: ['正反面结构', '卡片展示', '历史避重', '复习提醒'],
    config: sceneConfig('memory-cards', '记忆卡片', '标题作为卡片正面，正文填写背面答案、提示和补充说明。', [
      { title: '什么是间隔效应？', text: '答案：把复习分散到多个时间点，通常比一次集中学习记得更久。\n提示：关注“什么时候复习”。', tags: ['记忆卡片', '学习方法'] },
      { title: '什么是主动提取？', text: '答案：不先看答案，主动尝试从记忆中找回信息。\n提示：测试本身也是学习。', tags: ['记忆卡片', '学习方法'] },
    ], {
      display: {
        presetId: 'knowledge',
        defaultMode: 'card',
        templates: { title: '{{title}}', summary: '{{rawText}}', copy: '{{title}}\n{{rawText}}' },
      },
      automation: [{ kind: 'memory_reminder', patch: { intervalMinutes: 60 } }],
    }),
  },
  {
    id: 'image-inspiration-wall',
    name: '图片灵感墙',
    description: '面向图片、图集和图文素材，随机挑选视觉参考并使用媒体展示。',
    highlights: ['图片/图集', '视觉标签', '媒体展示', '单图抽取'],
    config: sceneConfig('image-inspiration-wall', '图片灵感墙', '拖入图片或图集，标题记录主题，标签记录色彩、构图和用途。', [
      { title: '开始建立图片灵感墙', text: '把参考图片拖入此素材库；建议使用“色彩、构图、风格、用途”等标签，之后可按标签筛选并随机浏览。', tags: ['图片灵感', '使用说明'] },
    ], {
      itemTypes: ['image', 'gallery', 'mixed'],
      display: { presetId: 'media', defaultMode: 'card' },
      importConfig: {
        splitOptions: { mode: 'page', separator: '---', minChars: 0, maxChars: 2000, smartMode: 'balanced', sourceType: 'image-ocr' },
        titleTemplate: '{文件名}-灵感{序号}',
      },
    }),
  },
]

export function normalizeSceneTemplatePackage(value: unknown): SceneTemplatePackageConfig | null {
  const source = recordValue(value)
  const material = recordValue(source.material)
  const groupName = textValue(material.groupName).trim().replace(/\s+/g, ' ').slice(0, 80)
  if (!groupName) return null
  const sceneId = textValue(source.sceneId).trim().slice(0, 80) || stableSceneId(groupName)
  const itemTypes = Array.isArray(material.recommendedItemTypes)
    ? material.recommendedItemTypes.filter(isMaterialItemType).slice(0, 4)
    : []
  const seedItems = Array.isArray(material.seedItems)
    ? material.seedItems.map(normalizeSeedItem).filter((item): item is SceneMaterialSeed => item !== null).slice(0, 100)
    : []
  const importPreset = normalizeDocumentImportPreset({
    ...recordValue(source.import),
    id: `scene-${sceneId}`,
    name: groupName,
  })
  const automation = Array.isArray(source.automation)
    ? source.automation.map(normalizeAutomationRule).filter((rule): rule is SceneTemplateAutomationRule => rule !== null).slice(0, 10)
    : []
  return {
    version: 1,
    sceneId,
    material: {
      groupName,
      structureLabel: textValue(material.structureLabel).trim().slice(0, 240),
      recommendedItemTypes: itemTypes.length ? itemTypes : ['text'],
      seedItems,
    },
    random: recordValue(source.random),
    display: editableDisplayConfig(recordValue(source.display)),
    import: importPreset ? documentImportConfig(importPreset) : { ...DEFAULT_DOCUMENT_IMPORT_PRESET_CONFIG },
    automation,
  }
}

export function nextSceneGroupName(baseName: string, groups: Array<Pick<MaterialGroup, 'name'>>) {
  const normalizedBase = baseName.trim().slice(0, 72) || '场景素材库'
  const names = new Set(groups.map((group) => group.name.trim()))
  if (!names.has(normalizedBase)) return normalizedBase
  for (let index = 2; index <= 999; index += 1) {
    const candidate = `${normalizedBase} ${index}`
    if (!names.has(candidate)) return candidate
  }
  return `${normalizedBase} ${Date.now()}`
}

export function scenePackageFeatureSummary(config: unknown) {
  const normalized = normalizeSceneTemplatePackage(config)
  if (!normalized) return '配置格式无效'
  const itemCount = normalized.material.seedItems.length
  const automationCount = normalized.automation.length
  return `${itemCount} 条示例 · ${normalized.display.presetId ?? 'default'} 展示 · ${automationCount} 条自动化预设`
}

function normalizeSeedItem(value: unknown): SceneMaterialSeed | null {
  const source = recordValue(value)
  const title = textValue(source.title).trim().slice(0, 200)
  const text = textValue(source.text).trim().slice(0, 200000)
  if (!title && !text) return null
  return {
    title: title || text.slice(0, 80),
    text: text || title,
    tags: Array.isArray(source.tags)
      ? [...new Set(source.tags.map(textValue).map((tag) => tag.trim()).filter(Boolean))].slice(0, 30)
      : [],
  }
}

function normalizeAutomationRule(value: unknown): SceneTemplateAutomationRule | null {
  const source = recordValue(value)
  const kind = source.kind
  if (typeof kind !== 'string' || !AUTOMATION_TASK_ORDER.includes(kind as AutomationTaskKind)) return null
  const safeKind = kind as AutomationTaskKind
  const patchSource = recordValue(source.patch)
  const normalized = normalizeAutomationTask(safeKind, patchSource)
  const patch: AutomationTaskPatch = {}
  if (typeof patchSource.enabled === 'boolean') patch.enabled = patchSource.enabled
  if (!isEventAutomationTask(safeKind) && patchSource.intervalMinutes !== undefined) patch.intervalMinutes = normalized.intervalMinutes
  if (patchSource.maxRetries !== undefined) patch.maxRetries = normalized.maxRetries
  if (safeKind === 'generate') {
    if (patchSource.generationCount !== undefined) patch.generationCount = normalized.generationCount
    if (typeof patchSource.generationAllowRepeat === 'boolean') patch.generationAllowRepeat = normalized.generationAllowRepeat
  } else if (safeKind === 'history_cleanup' && patchSource.historyRetentionDays !== undefined) {
    patch.historyRetentionDays = normalized.historyRetentionDays
  } else if (safeKind === 'backup') {
    if (patchSource.backupRetentionCount !== undefined) patch.backupRetentionCount = normalized.backupRetentionCount
    if (typeof patchSource.backupIncludeMedia === 'boolean') patch.backupIncludeMedia = normalized.backupIncludeMedia
    if (typeof patchSource.backupPreviewBeforeRestore === 'boolean') patch.backupPreviewBeforeRestore = normalized.backupPreviewBeforeRestore
  } else if (safeKind === 'directory_import' && patchSource.directoryPath !== undefined) {
    patch.directoryPath = normalized.directoryPath
  }
  return { kind: safeKind, patch }
}

function documentImportConfig(preset: NonNullable<ReturnType<typeof normalizeDocumentImportPreset>>) {
  return {
    splitOptions: preset.splitOptions,
    renderScale: preset.renderScale,
    imageOutputFormat: preset.imageOutputFormat,
    imageQuality: preset.imageQuality,
    autoSliceHeight: preset.autoSliceHeight,
    skipBlankSlices: preset.skipBlankSlices,
    trimBlankMargins: preset.trimBlankMargins,
    titleTemplate: preset.titleTemplate,
    version: preset.version,
  }
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function textValue(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
}

function isMaterialItemType(value: unknown): value is SceneTemplatePackageConfig['material']['recommendedItemTypes'][number] {
  return value === 'text' || value === 'image' || value === 'gallery' || value === 'mixed'
}

function stableSceneId(value: string) {
  let hash = 0x811c9dc5
  for (const char of value) {
    hash ^= char.charCodeAt(0)
    hash = Math.imul(hash, 0x01000193)
  }
  return `scene-${(hash >>> 0).toString(36)}`
}
