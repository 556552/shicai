import {
  allowedValue,
  booleanValue,
  boundedInteger,
  emptyPayload,
  optionalClientRequestId,
  optionalString,
  plainObject,
  positiveInteger,
  validateLimitOffset,
} from './commandSchemaUtils.mjs'

const TIMER_STATUSES = new Set(['all', 'completed', 'cancelled'])
const TIMER_MODES = new Set(['countdown', 'countup', 'open_ended'])

function mutationFields(source) {
  return {
    requestId: optionalClientRequestId(source.requestId),
    expectedRevision: positiveInteger(source.expectedRevision, '计时记录版本'),
  }
}

export const TIMER_COMMAND_PAYLOAD_SCHEMAS = {
  load_timer_state: emptyPayload,
  list_timer_records: (payload) => {
    const source = plainObject(payload)
    return {
      ...validateLimitOffset(source, { defaultLimit: 50, maxLimit: 100, maxOffset: 100_000 }),
      search: optionalString(source.search, '计时记录搜索', 80) ?? '',
      status: allowedValue(source.status, TIMER_STATUSES, '计时状态', 'all'),
    }
  },
  start_timer: (payload) => {
    const source = plainObject(payload)
    const clientSessionId = optionalClientRequestId(source.clientSessionId, '客户端计时编号')
    if (!clientSessionId) throw new Error('客户端计时编号不能为空')
    const targetDurationMs = source.targetDurationMs === undefined || source.targetDurationMs === null || source.targetDurationMs === ''
      ? null
      : boundedInteger(source.targetDurationMs, '目标时长', 1_000, 365 * 24 * 60 * 60 * 1_000)
    // 旧客户端没有 mode：按现有语义兼容为“有目标正向计时、无目标无限计时”。
    const mode = source.mode === undefined
      ? (targetDurationMs === null ? 'open_ended' : 'countup')
      : allowedValue(source.mode, TIMER_MODES, '计时模式', 'countup')
    if (mode === 'open_ended' && targetDurationMs !== null) throw new Error('无限计时不能设置目标时长')
    if (mode !== 'open_ended' && targetDurationMs === null) throw new Error('倒计时和正向计时必须设置目标时长')
    return {
      clientSessionId,
      contextLabel: optionalString(source.contextLabel, '计时上下文', 120) ?? '',
      contextModule: optionalString(source.contextModule, '计时模块', 40) ?? '',
      mode,
      name: optionalString(source.name, '计时名称', 80) || '未命名计时',
      requestId: optionalClientRequestId(source.requestId),
      startedAtMs: boundedInteger(source.startedAtMs, '开始时间', 1, Number.MAX_SAFE_INTEGER, Date.now()),
      targetDurationMs,
    }
  },
  pause_timer: (payload) => {
    const source = plainObject(payload)
    return { id: positiveInteger(source.id, '计时记录 ID'), ...mutationFields(source) }
  },
  resume_timer: (payload) => {
    const source = plainObject(payload)
    return { id: positiveInteger(source.id, '计时记录 ID'), ...mutationFields(source) }
  },
  finish_timer: (payload) => {
    const source = plainObject(payload)
    return {
      id: positiveInteger(source.id, '计时记录 ID'),
      name: optionalString(source.name, '计时名称', 80),
      note: optionalString(source.note, '计时备注', 2_000),
      ...mutationFields(source),
    }
  },
  discard_timer: (payload) => {
    const source = plainObject(payload)
    return { id: positiveInteger(source.id, '计时记录 ID'), ...mutationFields(source) }
  },
  update_timer_record: (payload) => {
    const source = plainObject(payload)
    return {
      id: positiveInteger(source.id, '计时记录 ID'),
      name: optionalString(source.name, '计时名称', 80),
      note: optionalString(source.note, '计时备注', 2_000),
      ...mutationFields(source),
    }
  },
  delete_timer_record: (payload) => {
    const source = plainObject(payload)
    return { id: positiveInteger(source.id, '计时记录 ID'), ...mutationFields(source) }
  },
  save_timer_preferences: (payload) => {
    const source = plainObject(payload)
    return {
      notificationsEnabled: booleanValue(source.notificationsEnabled, '计时提醒', false),
      requestId: optionalClientRequestId(source.requestId),
    }
  },
}
