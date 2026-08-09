export type AutomationTaskKind =
  | 'generate'
  | 'backup'
  | 'history_cleanup'
  | 'media_check'
  | 'memory_reminder'
  | 'feedback_reminder'
  | 'directory_import'
  | 'post_import_rules'

export type AutomationTaskStatus = 'idle' | 'queued' | 'running' | 'retrying' | 'success' | 'error'

export type AutomationRunRecord = {
  id: number
  taskKind: AutomationTaskKind
  triggerSource: 'scheduled' | 'manual' | 'event' | 'retry'
  attempt: number
  status: 'running' | 'success' | 'error'
  startedAt: string | null
  completedAt: string | null
  message: string
}

export type AutomationTaskConfig = {
  kind: AutomationTaskKind
  enabled: boolean
  intervalMinutes: number
  nextRunAt: string | null
  lastRunAt: string | null
  lastStatus: AutomationTaskStatus
  lastMessage: string
  retryCount: number
  maxRetries: number
  nextRetryAt: string | null
  recentRuns: AutomationRunRecord[]
  historyRetentionDays?: number
  directoryPath?: string
  directoryTargetGroupId?: number | null
  directoryArchivePath?: string
  directoryErrorPath?: string
  directoryStableSeconds?: number
  directoryRulesJson?: string
  generationCount?: number
  generationTargetGroupId?: number | null
  generationAllowRepeat?: boolean
  generationCustomFieldFilterText?: string
  backupRetentionCount?: number
  backupIncludeMedia?: boolean
  backupPreviewBeforeRestore?: boolean
}

export type AutomationTaskPatch = Partial<Omit<
  AutomationTaskConfig,
  'kind' | 'lastRunAt' | 'lastStatus' | 'lastMessage' | 'retryCount' | 'nextRetryAt' | 'recentRuns'
>>

export type AutomationTaskMeta = {
  title: string
  description: string
  runLabel: string
  eventDriven?: boolean
}

export type AutomationState = {
  version: 1
  tasks: Record<AutomationTaskKind, AutomationTaskConfig>
}

export const AUTOMATION_TASK_ORDER: AutomationTaskKind[] = [
  'generate',
  'backup',
  'history_cleanup',
  'media_check',
  'memory_reminder',
  'feedback_reminder',
  'directory_import',
  'post_import_rules',
]

export const AUTOMATION_TASK_META: Record<AutomationTaskKind, AutomationTaskMeta> = {
  generate: {
    title: '定时生成结果',
    description: '由服务端按指定素材库和数量自动抽取并写入历史。',
    runLabel: '生成一次',
  },
  backup: {
    title: '定时备份',
    description: '由服务端生成完整 ZIP 备份并按保留份数自动清理。',
    runLabel: '备份一次',
  },
  history_cleanup: {
    title: '定时清理历史',
    description: '按保留天数清理过期生成历史。',
    runLabel: '清理一次',
  },
  media_check: {
    title: '定时媒体巡检',
    description: '检查缺失、孤儿和异常媒体资源。',
    runLabel: '巡检一次',
  },
  memory_reminder: {
    title: '定时复习提醒增强',
    description: '由服务端按间隔检查到期复习并记录检查结果。',
    runLabel: '检查一次',
  },
  feedback_reminder: {
    title: '反馈验证提醒',
    description: '按安静时段、显式时机评价和每日预算推送到期验证，并自动重试临时失败。',
    runLabel: '检查一次',
  },
  directory_import: {
    title: '监听目录自动导入',
    description: '文件稳定后进入统一导入队列，并按规则分配素材库；完成后归档，失败后移入错误目录。',
    runLabel: '扫描一次',
  },
  post_import_rules: {
    title: '导入完成后自动执行规则',
    description: '检测到导入任务完成后自动运行自动打标签规则。',
    runLabel: '执行规则',
    eventDriven: true,
  },
}

const DEFAULT_TASKS: Record<AutomationTaskKind, AutomationTaskConfig> = {
  generate: { ...baseTask('generate', 1440), generationCount: 1, generationTargetGroupId: null, generationAllowRepeat: false, generationCustomFieldFilterText: '' },
  backup: {
    ...baseTask('backup', 1440),
    backupRetentionCount: 10,
    backupIncludeMedia: true,
    backupPreviewBeforeRestore: true,
  },
  history_cleanup: { ...baseTask('history_cleanup', 10080), historyRetentionDays: 90 },
  media_check: baseTask('media_check', 1440),
  memory_reminder: baseTask('memory_reminder', 5),
  feedback_reminder: baseTask('feedback_reminder', 15),
  directory_import: {
    ...baseTask('directory_import', 15),
    directoryPath: '',
    directoryTargetGroupId: null,
    directoryArchivePath: '',
    directoryErrorPath: '',
    directoryStableSeconds: 10,
    directoryRulesJson: '',
  },
  post_import_rules: { ...baseTask('post_import_rules', 0), nextRunAt: null },
}

function baseTask(kind: AutomationTaskKind, intervalMinutes: number): AutomationTaskConfig {
  return {
    kind,
    enabled: false,
    intervalMinutes,
    nextRunAt: null,
    lastRunAt: null,
    lastStatus: 'idle',
    lastMessage: '',
    retryCount: 0,
    maxRetries: 3,
    nextRetryAt: null,
    recentRuns: [],
  }
}

function validIso(value: unknown) {
  if (typeof value !== 'string' || !value) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? value : null
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number) {
  const number = Math.floor(safeNumber(value) ?? NaN)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, number))
}

function optionalPositiveNumber(value: unknown) {
  if (value === null || value === undefined || value === '') return null
  const number = Math.floor(safeNumber(value) ?? NaN)
  return Number.isFinite(number) && number > 0 ? number : null
}

function safeGet(value: unknown, key: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  try {
    return (value as Record<string, unknown>)[key]
  } catch {
    return undefined
  }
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
  if (typeof value === 'object' || typeof value === 'function') return ''
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- 结构化对象已在上方排除。
  return value == null ? '' : String(value)
}

function normalizeRunRecords(value: unknown): AutomationRunRecord[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 10).flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return []
    const taskKind = safeGet(entry, 'taskKind')
    const triggerSource = safeGet(entry, 'triggerSource')
    const status = safeGet(entry, 'status')
    if (!isAutomationTaskKind(taskKind)) return []
    if (typeof triggerSource !== 'string' || !['scheduled', 'manual', 'event', 'retry'].includes(triggerSource)) return []
    if (typeof status !== 'string' || !['running', 'success', 'error'].includes(status)) return []
    return [{
      id: boundedNumber(safeGet(entry, 'id'), 0, 0, Number.MAX_SAFE_INTEGER),
      taskKind,
      triggerSource: triggerSource as AutomationRunRecord['triggerSource'],
      attempt: boundedNumber(safeGet(entry, 'attempt'), 1, 1, 100),
      status: status as AutomationRunRecord['status'],
      startedAt: validIso(safeGet(entry, 'startedAt')),
      completedAt: validIso(safeGet(entry, 'completedAt')),
      message: safeText(safeGet(entry, 'message')).slice(0, 1000),
    }]
  })
}

export function isEventAutomationTask(kind: AutomationTaskKind) {
  return Boolean(AUTOMATION_TASK_META[kind]?.eventDriven)
}

export function normalizeAutomationTask(kind: AutomationTaskKind, value: Partial<AutomationTaskConfig> | null | undefined): AutomationTaskConfig {
  const safeKind = isAutomationTaskKind(kind) ? kind : 'generate'
  const defaults = DEFAULT_TASKS[safeKind]
  const eventDriven = isEventAutomationTask(safeKind)
  const source = value && typeof value === 'object' ? value : {}
  const lastStatus = safeGet(source, 'lastStatus')
  return {
    ...defaults,
    kind: safeKind,
    enabled: Boolean(safeGet(source, 'enabled')),
    intervalMinutes: eventDriven
      ? 0
      : boundedNumber(safeGet(source, 'intervalMinutes'), defaults.intervalMinutes, 1, 43200),
    nextRunAt: eventDriven ? null : validIso(safeGet(source, 'nextRunAt')),
    lastRunAt: validIso(safeGet(source, 'lastRunAt')),
    lastStatus: isAutomationTaskStatus(lastStatus)
      ? lastStatus
      : 'idle',
    lastMessage: safeText(safeGet(source, 'lastMessage')).slice(0, 240),
    retryCount: boundedNumber(safeGet(source, 'retryCount'), defaults.retryCount, 0, 100),
    maxRetries: boundedNumber(safeGet(source, 'maxRetries'), defaults.maxRetries, 0, 10),
    nextRetryAt: validIso(safeGet(source, 'nextRetryAt')),
    recentRuns: normalizeRunRecords(safeGet(source, 'recentRuns')),
    historyRetentionDays: safeKind === 'history_cleanup'
      ? boundedNumber(safeGet(source, 'historyRetentionDays'), defaults.historyRetentionDays ?? 90, 1, 3650)
      : undefined,
    directoryPath: safeKind === 'directory_import' ? safeText(safeGet(source, 'directoryPath')).slice(0, 500) : undefined,
    directoryTargetGroupId: safeKind === 'directory_import'
      ? optionalPositiveNumber(safeGet(source, 'directoryTargetGroupId'))
      : undefined,
    directoryArchivePath: safeKind === 'directory_import'
      ? safeText(safeGet(source, 'directoryArchivePath')).slice(0, 1000)
      : undefined,
    directoryErrorPath: safeKind === 'directory_import'
      ? safeText(safeGet(source, 'directoryErrorPath')).slice(0, 1000)
      : undefined,
    directoryStableSeconds: safeKind === 'directory_import'
      ? boundedNumber(safeGet(source, 'directoryStableSeconds'), defaults.directoryStableSeconds ?? 10, 1, 3600)
      : undefined,
    directoryRulesJson: safeKind === 'directory_import'
      ? safeText(safeGet(source, 'directoryRulesJson')).slice(0, 20000)
      : undefined,
    generationCount: safeKind === 'generate'
      ? boundedNumber(safeGet(source, 'generationCount'), defaults.generationCount ?? 1, 1, 10000)
      : undefined,
    generationTargetGroupId: safeKind === 'generate'
      ? optionalPositiveNumber(safeGet(source, 'generationTargetGroupId'))
      : undefined,
    generationAllowRepeat: safeKind === 'generate' ? Boolean(safeGet(source, 'generationAllowRepeat')) : undefined,
    generationCustomFieldFilterText: safeKind === 'generate' ? safeText(safeGet(source, 'generationCustomFieldFilterText')).slice(0, 2000) : undefined,
    backupRetentionCount: safeKind === 'backup'
      ? boundedNumber(safeGet(source, 'backupRetentionCount'), defaults.backupRetentionCount ?? 10, 1, 100)
      : undefined,
    backupIncludeMedia: safeKind === 'backup'
      ? safeGet(source, 'backupIncludeMedia') !== false
      : undefined,
    backupPreviewBeforeRestore: safeKind === 'backup'
      ? safeGet(source, 'backupPreviewBeforeRestore') !== false
      : undefined,
  }
}

function isAutomationTaskKind(value: unknown): value is AutomationTaskKind {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(AUTOMATION_TASK_META, value)
}

function isAutomationTaskStatus(value: unknown): value is AutomationTaskStatus {
  return value === 'idle' || value === 'queued' || value === 'running' || value === 'retrying' || value === 'success' || value === 'error'
}

export function createDefaultAutomationState(): AutomationState {
  return {
    version: 1,
    tasks: AUTOMATION_TASK_ORDER.reduce((tasks, kind) => ({
      ...tasks,
      [kind]: normalizeAutomationTask(kind, DEFAULT_TASKS[kind]),
    }), {} as Record<AutomationTaskKind, AutomationTaskConfig>),
  }
}

export function normalizeAutomationState(value: unknown): AutomationState {
  const source = value && typeof value === 'object' ? value : {}
  const sourceTasks = safeGet(source, 'tasks')
  return {
    version: 1,
    tasks: AUTOMATION_TASK_ORDER.reduce((tasks, kind) => ({
      ...tasks,
      [kind]: normalizeAutomationTask(kind, safeGet(sourceTasks, kind) as Partial<AutomationTaskConfig> | null | undefined),
    }), {} as Record<AutomationTaskKind, AutomationTaskConfig>),
  }
}
