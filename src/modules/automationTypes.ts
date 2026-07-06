export type AutomationTaskKind =
  | 'generate'
  | 'backup'
  | 'history_cleanup'
  | 'media_check'
  | 'memory_reminder'
  | 'directory_import'
  | 'post_import_rules'

export type AutomationTaskStatus = 'idle' | 'running' | 'success' | 'error'

export type AutomationTaskConfig = {
  kind: AutomationTaskKind
  enabled: boolean
  intervalMinutes: number
  nextRunAt: string | null
  lastRunAt: string | null
  lastStatus: AutomationTaskStatus
  lastMessage: string
  historyRetentionDays?: number
  directoryPath?: string
  directoryTargetGroupId?: number | null
}

export type AutomationTaskPatch = Partial<Omit<AutomationTaskConfig, 'kind'>>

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
  'directory_import',
  'post_import_rules',
]

export const AUTOMATION_TASK_META: Record<AutomationTaskKind, AutomationTaskMeta> = {
  generate: {
    title: '定时生成结果',
    description: '按当前生成规则自动抽取并写入历史。',
    runLabel: '生成一次',
  },
  backup: {
    title: '定时备份',
    description: '按当前运行模式导出完整数据备份。',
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
    description: '按间隔检查到期复习并切换到复习入口。',
    runLabel: '检查一次',
  },
  directory_import: {
    title: '监听目录自动导入',
    description: '保存监听路径与目标素材库，到点打开统一导入入口。',
    runLabel: '打开导入',
  },
  post_import_rules: {
    title: '导入完成后自动执行规则',
    description: '检测到导入任务完成后自动运行自动打标签规则。',
    runLabel: '执行规则',
    eventDriven: true,
  },
}

const DEFAULT_TASKS: Record<AutomationTaskKind, AutomationTaskConfig> = {
  generate: baseTask('generate', 1440),
  backup: baseTask('backup', 1440),
  history_cleanup: { ...baseTask('history_cleanup', 10080), historyRetentionDays: 90 },
  media_check: baseTask('media_check', 1440),
  memory_reminder: baseTask('memory_reminder', 60),
  directory_import: { ...baseTask('directory_import', 15), directoryPath: '', directoryTargetGroupId: null },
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
  }
}

function validIso(value: unknown) {
  if (typeof value !== 'string' || !value) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? value : null
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number) {
  const number = Math.floor(Number(value))
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, number))
}

function optionalPositiveNumber(value: unknown) {
  if (value === null || value === undefined || value === '') return null
  const number = Math.floor(Number(value))
  return Number.isFinite(number) && number > 0 ? number : null
}

export function isEventAutomationTask(kind: AutomationTaskKind) {
  return Boolean(AUTOMATION_TASK_META[kind]?.eventDriven)
}

export function normalizeAutomationTask(kind: AutomationTaskKind, value: Partial<AutomationTaskConfig> | null | undefined): AutomationTaskConfig {
  const defaults = DEFAULT_TASKS[kind]
  const eventDriven = isEventAutomationTask(kind)
  return {
    ...defaults,
    ...value,
    kind,
    enabled: Boolean(value?.enabled),
    intervalMinutes: eventDriven
      ? 0
      : boundedNumber(value?.intervalMinutes, defaults.intervalMinutes, 1, 43200),
    nextRunAt: eventDriven ? null : validIso(value?.nextRunAt),
    lastRunAt: validIso(value?.lastRunAt),
    lastStatus: ['idle', 'running', 'success', 'error'].includes(`${value?.lastStatus ?? ''}`)
      ? value?.lastStatus as AutomationTaskStatus
      : 'idle',
    lastMessage: `${value?.lastMessage ?? ''}`.slice(0, 240),
    historyRetentionDays: kind === 'history_cleanup'
      ? boundedNumber(value?.historyRetentionDays, defaults.historyRetentionDays ?? 90, 1, 3650)
      : undefined,
    directoryPath: kind === 'directory_import' ? `${value?.directoryPath ?? ''}`.slice(0, 500) : undefined,
    directoryTargetGroupId: kind === 'directory_import'
      ? optionalPositiveNumber(value?.directoryTargetGroupId)
      : undefined,
  }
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
  const source = value && typeof value === 'object' && 'tasks' in value
    ? value as { tasks?: Partial<Record<AutomationTaskKind, Partial<AutomationTaskConfig>>> }
    : {}
  return {
    version: 1,
    tasks: AUTOMATION_TASK_ORDER.reduce((tasks, kind) => ({
      ...tasks,
      [kind]: normalizeAutomationTask(kind, source.tasks?.[kind]),
    }), {} as Record<AutomationTaskKind, AutomationTaskConfig>),
  }
}
