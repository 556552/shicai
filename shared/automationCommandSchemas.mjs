import {
  allowedValue,
  booleanValue,
  boundedInteger,
  emptyPayload,
  nullablePositiveInteger,
  objectOrEmpty,
  optionalString,
  plainObject,
} from './commandSchemaUtils.mjs'

export const AUTOMATION_TASK_KINDS = new Set([
  'generate',
  'backup',
  'history_cleanup',
  'media_check',
  'memory_reminder',
  'feedback_reminder',
  'directory_import',
  'post_import_rules',
])

function automationKind(value) {
  return allowedValue(value, AUTOMATION_TASK_KINDS, '自动化任务类型')
}

function optionalPatchValue(source, key, normalize) {
  return Object.prototype.hasOwnProperty.call(source, key) ? normalize(source[key]) : undefined
}

export function validateAutomationTaskConfig(kind, value = {}) {
  const source = objectOrEmpty(value, '自动化任务配置')
  const eventDriven = kind === 'post_import_rules'
  return {
    kind,
    enabled: booleanValue(source.enabled, '启用状态', false),
    intervalMinutes: eventDriven
      ? 0
      : boundedInteger(source.intervalMinutes, '执行间隔', 1, 43200, 1440),
    maxRetries: boundedInteger(source.maxRetries, '最大重试次数', 0, 10, 3),
    nextRunAt: optionalString(source.nextRunAt, '下次执行时间', 40) ?? null,
    lastRunAt: optionalString(source.lastRunAt, '上次执行时间', 40) ?? null,
    lastStatus: optionalString(source.lastStatus, '上次执行状态', 20) ?? 'idle',
    lastMessage: optionalString(source.lastMessage, '上次执行说明', 500) ?? '',
    historyRetentionDays: kind === 'history_cleanup'
      ? boundedInteger(source.historyRetentionDays, '历史保留天数', 1, 3650, 90)
      : undefined,
    directoryPath: kind === 'directory_import'
      ? optionalString(source.directoryPath, '监听目录', 1000) ?? ''
      : undefined,
    directoryTargetGroupId: kind === 'directory_import'
      ? nullablePositiveInteger(source.directoryTargetGroupId, '目标素材库 ID')
      : undefined,
    directoryArchivePath: kind === 'directory_import'
      ? optionalString(source.directoryArchivePath, '归档目录', 1000) ?? ''
      : undefined,
    directoryErrorPath: kind === 'directory_import'
      ? optionalString(source.directoryErrorPath, '错误目录', 1000) ?? ''
      : undefined,
    directoryStableSeconds: kind === 'directory_import'
      ? boundedInteger(source.directoryStableSeconds, '文件稳定等待秒数', 1, 3600, 10)
      : undefined,
    directoryRulesJson: kind === 'directory_import'
      ? optionalString(source.directoryRulesJson, '目录分配规则', 20000) ?? ''
      : undefined,
    generationCount: kind === 'generate'
      ? boundedInteger(source.generationCount, '生成数量', 1, 10000, 1)
      : undefined,
    generationTargetGroupId: kind === 'generate'
      ? nullablePositiveInteger(source.generationTargetGroupId, '生成素材库 ID')
      : undefined,
    generationAllowRepeat: kind === 'generate'
      ? booleanValue(source.generationAllowRepeat, '允许重复', false)
      : undefined,
    generationCustomFieldFilterText: kind === 'generate'
      ? optionalString(source.generationCustomFieldFilterText, '自定义字段条件', 2000) ?? ''
      : undefined,
    backupRetentionCount: kind === 'backup'
      ? boundedInteger(source.backupRetentionCount, '自动备份保留份数', 1, 100, 10)
      : undefined,
    backupIncludeMedia: kind === 'backup'
      ? booleanValue(source.backupIncludeMedia, '备份包含媒体', true)
      : undefined,
    backupPreviewBeforeRestore: kind === 'backup'
      ? booleanValue(source.backupPreviewBeforeRestore, '恢复前差异预览', true)
      : undefined,
  }
}

function validateLoadAutomationState(payload) {
  return emptyPayload(payload)
}

function validateSaveAutomationState(payload) {
  const source = plainObject(payload)
  const state = objectOrEmpty(source.state, '自动化状态')
  const tasks = objectOrEmpty(state.tasks, '自动化任务列表')
  return {
    state: {
      version: 1,
      tasks: Object.fromEntries(
        [...AUTOMATION_TASK_KINDS]
          .filter((kind) => Object.prototype.hasOwnProperty.call(tasks, kind))
          .map((kind) => [kind, validateAutomationTaskConfig(kind, tasks[kind])]),
      ),
    },
  }
}

function validateUpdateAutomationTask(payload) {
  const source = plainObject(payload)
  const kind = automationKind(source.kind)
  const patchSource = objectOrEmpty(source.patch, '自动化任务变更')
  const eventDriven = kind === 'post_import_rules'
  return {
    kind,
    patch: {
      enabled: optionalPatchValue(patchSource, 'enabled', (value) => booleanValue(value, '启用状态')),
      intervalMinutes: eventDriven
        ? undefined
        : optionalPatchValue(patchSource, 'intervalMinutes', (value) => boundedInteger(value, '执行间隔', 1, 43200)),
      maxRetries: optionalPatchValue(patchSource, 'maxRetries', (value) => boundedInteger(value, '最大重试次数', 0, 10)),
      historyRetentionDays: kind === 'history_cleanup'
        ? optionalPatchValue(patchSource, 'historyRetentionDays', (value) => boundedInteger(value, '历史保留天数', 1, 3650))
        : undefined,
      directoryPath: kind === 'directory_import'
        ? optionalPatchValue(patchSource, 'directoryPath', (value) => optionalString(value, '监听目录', 1000) ?? '')
        : undefined,
      directoryTargetGroupId: kind === 'directory_import'
        ? optionalPatchValue(patchSource, 'directoryTargetGroupId', (value) => nullablePositiveInteger(value, '目标素材库 ID'))
        : undefined,
      directoryArchivePath: kind === 'directory_import'
        ? optionalPatchValue(patchSource, 'directoryArchivePath', (value) => optionalString(value, '归档目录', 1000) ?? '')
        : undefined,
      directoryErrorPath: kind === 'directory_import'
        ? optionalPatchValue(patchSource, 'directoryErrorPath', (value) => optionalString(value, '错误目录', 1000) ?? '')
        : undefined,
      directoryStableSeconds: kind === 'directory_import'
        ? optionalPatchValue(patchSource, 'directoryStableSeconds', (value) => boundedInteger(value, '文件稳定等待秒数', 1, 3600))
        : undefined,
      directoryRulesJson: kind === 'directory_import'
        ? optionalPatchValue(patchSource, 'directoryRulesJson', (value) => optionalString(value, '目录分配规则', 20000) ?? '')
        : undefined,
      generationCount: kind === 'generate'
        ? optionalPatchValue(patchSource, 'generationCount', (value) => boundedInteger(value, '生成数量', 1, 10000))
        : undefined,
      generationTargetGroupId: kind === 'generate'
        ? optionalPatchValue(patchSource, 'generationTargetGroupId', (value) => nullablePositiveInteger(value, '生成素材库 ID'))
        : undefined,
      generationAllowRepeat: kind === 'generate'
        ? optionalPatchValue(patchSource, 'generationAllowRepeat', (value) => booleanValue(value, '允许重复'))
        : undefined,
      generationCustomFieldFilterText: kind === 'generate'
        ? optionalPatchValue(patchSource, 'generationCustomFieldFilterText', (value) => optionalString(value, '自定义字段条件', 2000) ?? '')
        : undefined,
      backupRetentionCount: kind === 'backup'
        ? optionalPatchValue(patchSource, 'backupRetentionCount', (value) => boundedInteger(value, '自动备份保留份数', 1, 100))
        : undefined,
      backupIncludeMedia: kind === 'backup'
        ? optionalPatchValue(patchSource, 'backupIncludeMedia', (value) => booleanValue(value, '备份包含媒体'))
        : undefined,
      backupPreviewBeforeRestore: kind === 'backup'
        ? optionalPatchValue(patchSource, 'backupPreviewBeforeRestore', (value) => booleanValue(value, '恢复前差异预览'))
        : undefined,
    },
  }
}

function validateRunAutomationTask(payload) {
  const source = plainObject(payload)
  return { kind: automationKind(source.kind) }
}

export const AUTOMATION_COMMAND_PAYLOAD_SCHEMAS = {
  load_automation_state: validateLoadAutomationState,
  run_automation_task: validateRunAutomationTask,
  save_automation_state: validateSaveAutomationState,
  update_automation_task: validateUpdateAutomationTask,
}
