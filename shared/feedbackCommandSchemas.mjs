import {
  allowedValue,
  booleanValue,
  boundedInteger,
  objectArray,
  objectOrEmpty,
  optionalString,
  plainObject,
  requiredString,
} from './commandSchemaUtils.mjs'

const FEEDBACK_CONTEXTS = new Set(['generation', 'learning', 'life', 'system', 'work'])
const FEEDBACK_PHASES = new Set(['action', 'assessment', 'intent', 'outcome', 'reflection'])
const FEEDBACK_SOURCES = new Set(['explicit', 'system'])
const FEEDBACK_COACHING_MODES = new Set(['active', 'balanced', 'gentle'])
const FEEDBACK_RESEARCH_DESIGNS = new Set(['aa', 'micro-randomized', 'off', 'shadow'])
const FEEDBACK_RETENTION_DAYS = new Set([0, 30, 90, 180, 365, 1095])
const FEEDBACK_WATCH_ACTION_KINDS = new Set(['outcome', 'signal', 'verification'])
const FEEDBACK_WATCH_CONTEXTS = new Set(['learning', 'life', 'work'])
const MAX_FEEDBACK_EVENTS_PER_SYNC = 200
const MAX_FEEDBACK_EVENTS_PER_ARCHIVE_CHUNK = 5_000
const MAX_LEGACY_FEEDBACK_ARCHIVE_EVENTS = 20_000
const MAX_FEEDBACK_WATCH_ACTIONS_PER_SYNC = 200
const MAX_FEEDBACK_META_FIELDS = 24
const MAX_FEEDBACK_CLOCK_SKEW_MS = 24 * 60 * 60 * 1_000

function feedbackTimestamp(value, label) {
  const timestamp = requiredString(value, label, 40)
  const parsed = Date.parse(timestamp)
  if (!Number.isFinite(parsed)) throw new Error(`${label}不正确`)
  if (parsed > Date.now() + MAX_FEEDBACK_CLOCK_SKEW_MS) throw new Error(`${label}超出允许的设备时钟偏差`)
  return timestamp
}

function feedbackMeta(value) {
  const source = objectOrEmpty(value, '反馈上下文')
  const entries = Object.entries(source)
  if (entries.length > MAX_FEEDBACK_META_FIELDS) throw new Error('反馈上下文字段过多')
  return Object.fromEntries(entries.map(([rawKey, rawValue]) => {
    const key = requiredString(rawKey, '反馈上下文字段', 80)
    if (rawValue === null || typeof rawValue === 'boolean' || typeof rawValue === 'number') {
      return [key, rawValue]
    }
    if (typeof rawValue === 'string') return [key, optionalString(rawValue, '反馈上下文内容', 500) ?? '']
    throw new Error('反馈上下文只允许文本、数字、布尔值或空值')
  }))
}

function feedbackUnitInterval(value, fallback = 0) {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : fallback
}

function feedbackEnvelope(value) {
  if (value === undefined) return undefined
  const source = plainObject(value, '反馈事件信封')
  const provenance = plainObject(source.provenance, '反馈来源')
  const actors = new Set(['ai', 'expert', 'sensor', 'system', 'user'])
  const verificationStatuses = new Set(['disputed', 'unverified', 'user-confirmed', 'verified'])
  const evidenceKinds = new Set(['answer', 'artifact', 'event', 'external', 'human', 'sensor', 'test'])
  const decision = source.decision === undefined ? undefined : plainObject(source.decision, '反馈决策审计')
  const candidates = decision === undefined ? [] : objectArray(decision.candidates, '反馈候选动作', 12).map((value) => {
    const candidate = plainObject(value, '反馈候选动作')
    return {
      action: requiredString(candidate.action, '反馈候选动作', 80),
      burden: feedbackUnitInterval(candidate.burden),
      dependencyRisk: feedbackUnitInterval(candidate.dependencyRisk),
      expectedBenefit: feedbackUnitInterval(candidate.expectedBenefit),
      probability: feedbackUnitInterval(candidate.probability),
      reason: optionalString(candidate.reason, '反馈候选原因', 240) ?? '',
      risk: feedbackUnitInterval(candidate.risk),
      scoreLowerBound: Math.max(-1, Math.min(1, Number(candidate.scoreLowerBound) || 0)),
    }
  })
  return {
    actor: allowedValue(source.actor, actors, '反馈行为主体', 'system'),
    consentScope: allowedValue(source.consentScope, new Set(['local-analysis', 'research-opt-in', 'sync']), '反馈同意范围', 'sync'),
    correctionReason: optionalString(source.correctionReason, '反馈修订原因', 240),
    decision: decision === undefined ? undefined : {
      candidates,
      chosenAction: requiredString(decision.chosenAction, '反馈已选动作', 80),
      decisionReason: optionalString(decision.decisionReason, '反馈决策原因', 240) ?? '',
      expectedBenefit: feedbackUnitInterval(decision.expectedBenefit),
      expectedBurden: feedbackUnitInterval(decision.expectedBurden),
      modelVersion: optionalString(decision.modelVersion, '反馈模型版本', 80),
      policyVersion: requiredString(decision.policyVersion, '反馈策略版本', 80),
      researchArm: optionalString(decision.researchArm, '反馈研究分组', 80),
    },
    deviceId: optionalString(source.deviceId, '反馈设备 ID', 120),
    evidenceReferences: objectArray(source.evidenceReferences, '反馈证据引用', 24).map((value) => {
      const reference = plainObject(value, '反馈证据引用')
      return {
        id: requiredString(reference.id, '反馈证据 ID', 120),
        kind: allowedValue(reference.kind, evidenceKinds, '反馈证据类型', 'event'),
        label: optionalString(reference.label, '反馈证据标签', 120),
        verificationStatus: allowedValue(reference.verificationStatus, verificationStatuses, '反馈证据验证状态', 'unverified'),
      }
    }),
    occurredAt: feedbackTimestamp(source.occurredAt, '反馈发生时间'),
    previousEventId: optionalString(source.previousEventId, '上一反馈事件 ID', 120),
    provenance: {
      detail: optionalString(provenance.detail, '反馈来源说明', 240),
      source: allowedValue(provenance.source, actors, '反馈来源主体', 'system'),
      uncertainty: provenance.uncertainty === undefined ? undefined : feedbackUnitInterval(provenance.uncertainty),
      verificationStatus: allowedValue(provenance.verificationStatus, verificationStatuses, '反馈来源验证状态', 'unverified'),
    },
    recordedAt: feedbackTimestamp(source.recordedAt, '反馈记录时间'),
    retentionPolicy: allowedValue(source.retentionPolicy, new Set(['account-setting', 'local-only', 'session']), '反馈保留策略', 'account-setting'),
    schemaVersion: boundedInteger(source.schemaVersion, '反馈协议版本', 2, 2, 2),
    sensitivity: allowedValue(source.sensitivity, new Set(['normal', 'personal', 'sensitive']), '反馈敏感等级', 'personal'),
    storageScope: allowedValue(source.storageScope, new Set(['account', 'device', 'local-only']), '反馈存储范围', 'account'),
  }
}

function feedbackEvent(value) {
  const source = plainObject(value, '反馈事件')
  const createdAt = feedbackTimestamp(source.createdAt, '反馈时间')
  return {
    context: allowedValue(source.context, FEEDBACK_CONTEXTS, '反馈场景', 'system'),
    createdAt,
    envelope: feedbackEnvelope(source.envelope),
    id: requiredString(source.id, '反馈事件 ID', 120),
    label: requiredString(source.label, '反馈说明', 240),
    loopId: optionalString(source.loopId, '反馈闭环 ID', 120),
    meta: feedbackMeta(source.meta),
    note: optionalString(source.note, '反馈备注', 500),
    phase: allowedValue(source.phase, FEEDBACK_PHASES, '反馈阶段', 'outcome'),
    reason: optionalString(source.reason, '反馈原因', 120),
    source: allowedValue(source.source, FEEDBACK_SOURCES, '反馈来源', 'explicit'),
    value: optionalString(source.value, '反馈值', 120) ?? '',
  }
}

function feedbackSettings(value) {
  const source = plainObject(value, '反馈设置')
  const retentionDays = boundedInteger(source.retentionDays, '反馈保留天数', 0, 1095, 0)
  if (!FEEDBACK_RETENTION_DAYS.has(retentionDays)) throw new Error('反馈保留天数不支持')
  return {
    adaptiveInterventionsEnabled: booleanValue(source.adaptiveInterventionsEnabled, '启用自适应反馈', true),
    allowExperimentalInterventions: booleanValue(source.allowExperimentalInterventions, '允许实验性反馈', false),
    captureSystemNotices: booleanValue(source.captureSystemNotices, '保留系统回应', true),
    coachEnabled: booleanValue(source.coachEnabled, '启用反馈教练', true),
    coachingMode: allowedValue(source.coachingMode, FEEDBACK_COACHING_MODES, '教练强度', 'balanced'),
    enabled: booleanValue(source.enabled, '启用反馈层', true),
    fadeOutEnabled: booleanValue(source.fadeOutEnabled, '反馈渐隐', true),
    promptAfterGeneration: booleanValue(source.promptAfterGeneration, '生成后提示反馈', false),
    quietHoursEnd: boundedInteger(source.quietHoursEnd, '安静时段结束', 0, 23, 8),
    quietHoursStart: boundedInteger(source.quietHoursStart, '安静时段开始', 0, 23, 22),
    researchDesign: allowedValue(source.researchDesign, FEEDBACK_RESEARCH_DESIGNS, '反馈研究设计', 'off'),
    retentionDays,
    researchModeEnabled: booleanValue(source.researchModeEnabled, '反馈研究模式', false),
    sensitiveMode: booleanValue(source.sensitiveMode, '反馈敏感模式', false),
    trainingReminders: booleanValue(source.trainingReminders, '反馈训练提醒', false),
  }
}

function feedbackWatchAction(value) {
  const source = plainObject(value, '手表反馈动作')
  const occurredAt = feedbackTimestamp(source.occurredAt, '手表反馈时间')
  return {
    id: requiredString(source.id, '手表动作 ID', 120),
    kind: allowedValue(source.kind, FEEDBACK_WATCH_ACTION_KINDS, '手表动作类型', 'signal'),
    loopId: requiredString(source.loopId, '反馈闭环 ID', 120),
    context: allowedValue(source.context, FEEDBACK_WATCH_CONTEXTS, '反馈场景', 'work'),
    value: requiredString(source.value, '手表反馈值', 120),
    note: optionalString(source.note, '手表反馈备注', 500),
    occurredAt,
  }
}

export const FEEDBACK_COMMAND_PAYLOAD_SCHEMAS = {
  append_feedback_events: (payload) => {
    const source = plainObject(payload)
    return {
      events: objectArray(source.events, '反馈事件', MAX_FEEDBACK_EVENTS_PER_SYNC).map(feedbackEvent),
    }
  },
  clear_feedback_events: () => ({}),
  export_feedback_archive: (payload) => {
    const source = plainObject(payload)
    const paginated = Object.hasOwn(source, 'afterId')
      || Object.hasOwn(source, 'limit')
      || Object.hasOwn(source, 'snapshotMaxId')
      || Object.hasOwn(source, 'snapshotTotalEventCount')
    return {
      afterId: boundedInteger(source.afterId, '反馈归档游标', 0, Number.MAX_SAFE_INTEGER, 0),
      limit: boundedInteger(source.limit, '反馈归档分块大小', 1, MAX_FEEDBACK_EVENTS_PER_ARCHIVE_CHUNK, 2_000),
      paginated,
      snapshotMaxId: source.snapshotMaxId === undefined
        ? undefined
        : boundedInteger(source.snapshotMaxId, '反馈归档快照', 0, Number.MAX_SAFE_INTEGER, 0),
      snapshotTotalEventCount: source.snapshotTotalEventCount === undefined
        ? undefined
        : boundedInteger(source.snapshotTotalEventCount, '反馈归档快照事件数', 0, Number.MAX_SAFE_INTEGER, 0),
    }
  },
  import_feedback_archive: (payload) => {
    const source = plainObject(payload)
    const archive = plainObject(source.archive, '反馈训练归档')
    const transferId = optionalString(source.transferId, '反馈归档传输 ID', 120)
    return {
      archive: {
        // 旧客户端仍会一次发送最多 20,000 条；新客户端使用更小的原子传输分块。
        events: objectArray(
          archive.events,
          '反馈训练归档事件',
          transferId ? MAX_FEEDBACK_EVENTS_PER_ARCHIVE_CHUNK : MAX_LEGACY_FEEDBACK_ARCHIVE_EVENTS,
        ).map(feedbackEvent),
        settings: archive.settings === undefined ? undefined : feedbackSettings(archive.settings),
        version: boundedInteger(archive.version, '反馈训练归档版本', 1, 2, 1),
      },
      chunkIndex: boundedInteger(source.chunkIndex, '反馈归档分块序号', 0, 1_000_000, 0),
      finalChunk: booleanValue(source.finalChunk, '反馈归档最终分块', true),
      mode: allowedValue(source.mode, new Set(['merge', 'replace']), '反馈训练导入模式', 'merge'),
      transferId,
    }
  },
  issue_feedback_watch_token: (payload) => {
    const source = plainObject(payload)
    return {
      deviceId: optionalString(source.deviceId, 'Apple Watch 设备 ID', 120) ?? 'legacy-watch',
      deviceName: optionalString(source.deviceName, 'Apple Watch 名称', 120) ?? 'Apple Watch',
    }
  },
  load_feedback_state: (payload) => {
    const source = plainObject(payload)
    return { afterId: boundedInteger(source.afterId, '反馈同步游标', 0, Number.MAX_SAFE_INTEGER, 0) }
  },
  save_feedback_settings: (payload) => {
    const source = plainObject(payload)
    return { settings: feedbackSettings(source.settings) }
  },
  sync_feedback_watch_actions: (payload) => {
    const source = plainObject(payload)
    const diagnostics = source.diagnostics === undefined
      ? undefined
      : plainObject(source.diagnostics, '手表同步诊断')
    const oldestPendingAt = optionalString(diagnostics?.oldestPendingAt, '最早待同步时间', 40)
    if (oldestPendingAt && !Number.isFinite(Date.parse(oldestPendingAt))) throw new Error('最早待同步时间不正确')
    return {
      actions: objectArray(source.actions, '手表反馈动作', MAX_FEEDBACK_WATCH_ACTIONS_PER_SYNC)
        .map(feedbackWatchAction),
      diagnostics: diagnostics === undefined ? undefined : {
        oldestPendingAt,
        pendingCount: boundedInteger(diagnostics.pendingCount, '待同步数量', 0, 5_000, 0),
        retryCount: boundedInteger(diagnostics.retryCount, '重试次数', 0, 1_000_000, 0),
        transport: allowedValue(diagnostics.transport, new Set(['direct', 'iphone']), '同步通道', 'iphone'),
      },
    }
  },
}
