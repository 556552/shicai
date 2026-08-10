import {
  allowedValue,
  boundedInteger,
  emptyPayload,
  objectArray,
  objectOrEmpty,
  optionalClientRequestId,
  optionalString,
  optionalText,
  plainObject,
  positiveInteger,
  requiredString,
  requiredText,
  stringArray,
} from './commandSchemaUtils.mjs'

const WORKFLOW_LAUNCHER_MODES = new Set(['off', 'manual', 'first-run'])
const WORKFLOW_ONBOARDING_ACTIONS = new Set(['dismiss', 'complete', 'reset'])

function boundedJsonObject(value, label, maxLength = 400_000) {
  const normalized = objectOrEmpty(value, label)
  if (JSON.stringify(normalized).length > maxLength) throw new Error(`${label} 过大`)
  return normalized
}

function validateWorkflowItem(value, index) {
  const source = plainObject(value, `工作流素材 ${index + 1}`)
  const text = requiredText(source.text, `工作流素材 ${index + 1} 正文`)
  return {
    title: optionalString(source.title, `工作流素材 ${index + 1} 标题`, 200) || text.trim().slice(0, 80),
    text,
    tags: stringArray(source.tags, `工作流素材 ${index + 1} 标签`, 30),
  }
}

function validateInstallWorkflow(payload) {
  const source = plainObject(payload)
  const items = objectArray(source.items, '工作流素材', 500).map(validateWorkflowItem)
  const requestId = optionalClientRequestId(source.requestId)
  if (!requestId) throw new Error('工作流安装请求编号不能为空')
  return {
    workflowKey: requiredString(source.workflowKey, '工作流标识', 80),
    workflowVersion: boundedInteger(source.workflowVersion, '工作流版本', 1, 1000, 1),
    name: requiredString(source.name, '工作流名称', 120),
    groupName: requiredString(source.groupName, '素材库名称', 120),
    requestId,
    contentMode: allowedValue(source.contentMode, new Set(['sample', 'custom']), '内容模式', 'sample'),
    items,
    config: boundedJsonObject(source.config, '工作流配置'),
    definition: boundedJsonObject(source.definition, '工作流定义'),
    setup: boundedJsonObject(source.setup, '工作流设置'),
  }
}

function validateWorkflowPreference(payload) {
  const source = plainObject(payload)
  return {
    action: allowedValue(source.action, WORKFLOW_ONBOARDING_ACTIONS, '引导操作', 'dismiss'),
    mode: allowedValue(source.mode, WORKFLOW_LAUNCHER_MODES, '工作流入口模式', 'first-run'),
    onboardingVersion: boundedInteger(source.onboardingVersion, '引导版本', 0, 1000, 1),
  }
}

function validateUndoWorkflow(payload) {
  const source = plainObject(payload)
  return {
    instanceId: positiveInteger(source.instanceId, '工作流实例 ID'),
    reason: optionalText(source.reason, '撤销原因', 500) ?? '',
  }
}

export const WORKFLOW_COMMAND_PAYLOAD_SCHEMAS = Object.freeze({
  dismiss_workflow_launcher: validateWorkflowPreference,
  install_workflow: validateInstallWorkflow,
  load_workflow_launcher_state: emptyPayload,
  undo_workflow_install: validateUndoWorkflow,
})
