import {
  allowedValue,
  booleanValue,
  boundedInteger,
  objectOrEmpty,
  optionalNumber,
  optionalString,
  plainObject,
  positiveInteger,
  requiredString,
} from './commandSchemaUtils.mjs'

const LEARNING_ACTIONS = new Set([
  'read',
  'recall',
  'answer',
  'explain',
  'compare',
  'solve',
  'create',
  'reflect',
  'feedback',
  'schedule',
])
const LEARNING_GOALS = new Set(['remember', 'understand', 'apply', 'solve', 'create'])
const LEARNING_SOURCE_TYPES = new Set(['manual', 'material', 'history', 'reading', 'memory'])
const LEARNING_ERROR_TYPES = new Set([
  '',
  'concept',
  'memory',
  'condition',
  'calculation',
  'comprehension',
  'expression',
  'uncertain',
])
const MAX_LEARNING_STEPS = 40

function validateLearningStep(value, index) {
  const source = plainObject(value)
  return {
    key: requiredString(source.key || `step-${index + 1}`, '学习步骤标识', 64),
    action: allowedValue(source.action, LEARNING_ACTIONS, '学习动作', 'reflect'),
    title: requiredString(source.title, '学习步骤标题', 120),
    prompt: optionalString(source.prompt, '学习步骤说明', 2_000) ?? '',
    optional: booleanValue(source.optional, '可选学习步骤', false),
  }
}

function validateStartLearningSession(payload) {
  const source = plainObject(payload)
  const rawSteps = Array.isArray(source.steps) ? source.steps : []
  if (!rawSteps.length) throw new Error('学习方法至少需要一个步骤')
  if (rawSteps.length > MAX_LEARNING_STEPS) throw new Error(`学习步骤不能超过 ${MAX_LEARNING_STEPS} 个`)
  return {
    ...source,
    methodId: requiredString(source.methodId, '学习方法', 80),
    methodVersion: boundedInteger(source.methodVersion, '学习方法版本', 1, 10_000, 1),
    sourceType: allowedValue(source.sourceType, LEARNING_SOURCE_TYPES, '学习来源', 'manual'),
    sourceId: source.sourceId === undefined || source.sourceId === null || `${source.sourceId}`.trim() === ''
      ? null
      : positiveInteger(source.sourceId, '学习来源 ID'),
    reviewSessionId: source.reviewSessionId === undefined || source.reviewSessionId === null || `${source.reviewSessionId}`.trim() === ''
      ? null
      : positiveInteger(source.reviewSessionId, '复习来源会话 ID'),
    sourceTitle: requiredString(source.sourceTitle, '学习内容', 240),
    goal: allowedValue(source.goal, LEARNING_GOALS, '学习目标', 'understand'),
    durationMinutes: boundedInteger(source.durationMinutes, '学习时长', 1, 240, 15),
    steps: rawSteps.map(validateLearningStep),
  }
}

function validateAdvanceLearningSession(payload) {
  const source = plainObject(payload)
  const score = source.score === undefined || source.score === null
    ? null
    : optionalNumber(source.score, '学习评分', 0)
  if (score !== null && (score < 0 || score > 1)) throw new Error('学习评分必须在 0-1 之间')
  return {
    ...source,
    sessionId: positiveInteger(source.sessionId, '学习会话 ID'),
    stepKey: requiredString(source.stepKey, '学习步骤标识', 64),
    actionType: allowedValue(source.actionType, LEARNING_ACTIONS, '学习动作', 'reflect'),
    response: optionalString(source.response, '学习回答', 50_000) ?? '',
    score,
    confidence: boundedInteger(source.confidence, '信心评分', 0, 4, 0),
    usedHint: booleanValue(source.usedHint, '是否使用提示', false),
    errorType: allowedValue(source.errorType ?? '', LEARNING_ERROR_TYPES, '错误类型', ''),
    durationMs: boundedInteger(source.durationMs, '步骤用时', 0, 86_400_000, 0),
    feedback: objectOrEmpty(source.feedback, '学习反馈'),
    nextStep: boundedInteger(source.nextStep, '下一学习步骤', 0, MAX_LEARNING_STEPS, 0),
    completed: booleanValue(source.completed, '学习是否完成', false),
  }
}

export const LEARNING_COMMAND_PAYLOAD_SCHEMAS = {
  abandon_learning_session: (payload) => {
    const source = plainObject(payload)
    return { ...source, sessionId: positiveInteger(source.sessionId, '学习会话 ID') }
  },
  advance_learning_session: validateAdvanceLearningSession,
  load_learning_overview: () => ({}),
  load_learning_source: (payload) => {
    const source = plainObject(payload)
    return { ...source, sessionId: positiveInteger(source.sessionId, '学习会话 ID') }
  },
  start_learning_session: validateStartLearningSession,
}
