// 中文注释：核心命令响应的轻量运行时校验。
// 请求侧已有 shared/commandSchemas 校验，响应侧此前是 `body as T` 裸断言：
// 代理错误页、旧版服务或字段缺失会以更深层的运行时错误暴露、难以定位。
// 这里按「存量渐进治理」的方式先覆盖 AppData 这类核心响应；
// 未注册的命令保持原样透传，后续命令按需在注册表登记即可。
import type { AppData, AppDataResourceResponse, MaterialDetail } from './modules/appSupport'
import type { TimerRecordPage, TimerState } from './modules/timerTypes'
import type { ActionCounterState } from './modules/actionCounterTypes'

export type ResponseFieldCheck = (value: unknown) => boolean

type ResponseContract = {
  /** 校验失败提示里使用的响应结构名称。 */
  label: string
  /** 顶层字段 → 校验器；字段缺失或校验不通过即判定响应异常。 */
  fields: Record<string, ResponseFieldCheck>
}

export const isRecordValue: ResponseFieldCheck = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
export const isArrayValue: ResponseFieldCheck = (value) => Array.isArray(value)
export const isFiniteNumberValue: ResponseFieldCheck = (value) =>
  typeof value === 'number' && Number.isFinite(value)
export const isStringValue: ResponseFieldCheck = (value) => typeof value === 'string'

export function nullableValue(check: ResponseFieldCheck): ResponseFieldCheck {
  return (value) => value === null || check(value)
}

export function optionalValue(check: ResponseFieldCheck): ResponseFieldCheck {
  return (value) => value === undefined || check(value)
}

export function arrayOfValue(check: ResponseFieldCheck): ResponseFieldCheck {
  return (value) => Array.isArray(value) && value.every((entry) => check(entry))
}

/** 列表实体的最低要求：对象且带有限数值 id，深层字段仍由消费方按需规整。 */
const isEntityRecord: ResponseFieldCheck = (value) =>
  isRecordValue(value) && isFiniteNumberValue((value as { id?: unknown }).id)

const isMaterialDetailItem: ResponseFieldCheck = (value) => {
  if (!isEntityRecord(value)) return false
  const item = value as Record<string, unknown>
  return isFiniteNumberValue(item.groupId)
    && typeof item.value === 'string'
    && (item.itemType === 'text' || item.itemType === 'image' || item.itemType === 'gallery' || item.itemType === 'mixed')
}

const isMaterialDetailAsset: ResponseFieldCheck = (value) => {
  if (!isEntityRecord(value)) return false
  const asset = value as Record<string, unknown>
  return isFiniteNumberValue(asset.itemId)
    && typeof asset.fileName === 'string'
    && typeof asset.mimeType === 'string'
}

const isTimerSession: ResponseFieldCheck = (value) => {
  if (!isEntityRecord(value)) return false
  const session = value as Record<string, unknown>
  return isFiniteNumberValue(session.revision)
    && isStringValue(session.clientSessionId)
    && ['manual', 'auto_finish'].includes(String(session.completionPolicy))
    && isStringValue(session.name)
    && isStringValue(session.note)
    && ['countdown', 'countup', 'open_ended'].includes(String(session.mode))
    && typeof session.status === 'string'
    && ['running', 'paused', 'completed', 'cancelled'].includes(session.status)
    && isFiniteNumberValue(session.accumulatedMs)
    && nullableValue(isFiniteNumberValue)(session.targetDurationMs)
    && nullableValue(isFiniteNumberValue)(session.runningSinceMs)
    && nullableValue(isFiniteNumberValue)(session.pausedSinceMs)
    && isFiniteNumberValue(session.startedAtMs)
    && nullableValue(isFiniteNumberValue)(session.endedAtMs)
}

const ACTION_COUNTER_STATE_CONTRACT: ResponseContract = {
  label: 'ActionCounterState',
  fields: {
    actionWords: arrayOfValue(isStringValue),
    animationEnabled: (value) => typeof value === 'boolean',
    clickCount: (value) => isFiniteNumberValue(value) && Number(value) >= 0,
    configRevision: (value) => isFiniteNumberValue(value) && Number(value) >= 0,
    counterEpoch: (value) => isFiniteNumberValue(value) && Number(value) >= 1,
    createdAtMs: nullableValue(isFiniteNumberValue),
    effectPreset: (value) => value === 'float',
    hapticEnabled: (value) => typeof value === 'boolean',
    lastClickedAtMs: nullableValue(isFiniteNumberValue),
    name: optionalValue(isStringValue),
    note: isStringValue,
    scopeKey: isStringValue,
    scopeType: isStringValue,
    updatedAtMs: nullableValue(isFiniteNumberValue),
  } satisfies Record<keyof ActionCounterState, ResponseFieldCheck>,
}

const isSourceArtifactPart: ResponseFieldCheck = (value) => {
  if (!isRecordValue(value)) return false
  const part = value as Record<string, unknown>
  return isStringValue(part.mimeType)
    && (part.role === 'canonical' || part.role === 'original' || part.role === 'derived')
    && (part.encoding === 'utf-16le-code-units' || part.role !== 'canonical' && part.encoding === 'binary')
    && isStringValue(part.dataBase64)
    && Number.isSafeInteger(part.byteLength) && Number(part.byteLength) >= 0
    && isStringValue(part.sha256)
    && (part.itemIndex === undefined || Number.isSafeInteger(part.itemIndex) && Number(part.itemIndex) >= 0 && Number(part.itemIndex) <= 2000)
    && (part.nativeType === undefined || typeof part.nativeType === 'string' && part.nativeType.length <= 200)
}

const isSourceArtifactFile: ResponseFieldCheck = (value) => {
  if (!isRecordValue(value)) return false
  const file = value as Record<string, unknown>
  return isFiniteNumberValue(file.sortOrder)
    && isStringValue(file.fileName)
    && isStringValue(file.mimeType)
    && isFiniteNumberValue(file.byteLength)
    && isFiniteNumberValue(file.lastModified)
    && isStringValue(file.sha256)
}

const isMaterialSourceArtifact: ResponseFieldCheck = (value) => {
  if (!isRecordValue(value)) return false
  const artifact = value as Record<string, unknown>
  return (artifact.schemaVersion === 1 || artifact.schemaVersion === 2)
    && isStringValue(artifact.sourceKind)
    && isStringValue(artifact.captureMode)
    && isStringValue(artifact.capturedAt)
    && isStringValue(artifact.primaryMimeType)
    && arrayOfValue(isSourceArtifactPart)(artifact.parts)
    // 原生表示只能由 v2 响应携带，避免把二进制伪装成旧版文本。
    && (artifact.schemaVersion === 2 || artifact.captureMode !== 'native-clipboard'
      && (artifact.parts as Record<string, unknown>[]).every((part) => part.encoding !== 'binary' && part.role !== 'derived'))
    && arrayOfValue(isSourceArtifactFile)(artifact.files)
    && isFiniteNumberValue(artifact.revision)
    && isStringValue(artifact.manifestSha256)
    && isFiniteNumberValue(artifact.byteLength)
    && isStringValue(artifact.createdAt)
    && (artifact.integrityVerified === undefined || typeof artifact.integrityVerified === 'boolean')
}

const isCollectorDate: ResponseFieldCheck = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value))
const isCollectorDevice: ResponseFieldCheck = (value) => {
  if (!isRecordValue(value)) return false
  const device = value as Record<string, unknown>
  return ['id', 'label', 'platform', 'agentVersion'].every((key) => typeof device[key] === 'string' && Boolean(device[key]))
    && ['macos', 'windows', 'linux'].includes(String(device.platform))
    && ['active', 'revoked'].includes(String(device.status)) && isCollectorDate(device.lastSeenAt)
}
const isCollectorPairing: ResponseFieldCheck = (value) => {
  if (!isRecordValue(value)) return false
  const pairing = value as Record<string, unknown>
  return typeof pairing.id === 'string' && Boolean(pairing.id)
    && typeof pairing.scope === 'string' && Boolean(pairing.scope) && isCollectorDate(pairing.expiresAt)
}

// 中文注释：AppData 是应用启动与多数写操作的共同返回体；
// 字段清单通过 satisfies 与 src/modules/appSupport.ts 的 AppData 类型对齐，防止拼写漂移。
const APP_DATA_CONTRACT: ResponseContract = {
  label: 'AppData',
  fields: {
    dbConfig: isRecordValue,
    status: isRecordValue,
    settings: isRecordValue,
    categories: optionalValue(isArrayValue),
    groups: arrayOfValue(isEntityRecord),
    activeGroupId: nullableValue(isFiniteNumberValue),
    items: arrayOfValue(isEntityRecord),
    materialPage: optionalValue(isRecordValue),
    history: arrayOfValue(isEntityRecord),
    historyPage: optionalValue(isRecordValue),
    presets: isArrayValue,
    quoteGroups: isArrayValue,
    quoteItems: isArrayValue,
    memory: isRecordValue,
  } satisfies Partial<Record<keyof AppData, ResponseFieldCheck>>,
}

const APP_DATA_RESOURCES_CONTRACT: ResponseContract = {
  label: 'AppDataResourceResponse',
  fields: {
    resources: isRecordValue,
    versions: isRecordValue,
  } satisfies Record<keyof AppDataResourceResponse, ResponseFieldCheck>,
}

const MATERIAL_DETAIL_CONTRACT: ResponseContract = {
  label: 'MaterialDetail',
  fields: {
    item: isMaterialDetailItem,
    assets: arrayOfValue(isMaterialDetailAsset),
    sourceArtifact: optionalValue(nullableValue(isMaterialSourceArtifact)),
    relationSummary: optionalValue((value) =>
      isRecordValue(value)
      && isFiniteNumberValue((value as Record<string, unknown>).outgoingCount)
      && isFiniteNumberValue((value as Record<string, unknown>).incomingCount)
      && isFiniteNumberValue((value as Record<string, unknown>).total)),
  } satisfies Record<keyof MaterialDetail, ResponseFieldCheck>,
}

const TIMER_STATE_CONTRACT: ResponseContract = {
  label: 'TimerState',
  fields: {
    activeSession: nullableValue(isTimerSession),
    preferences: (value) => isRecordValue(value)
      && typeof (value as Record<string, unknown>).notificationsEnabled === 'boolean'
      && typeof (value as Record<string, unknown>).soundEnabled === 'boolean'
      && typeof (value as Record<string, unknown>).hapticsEnabled === 'boolean',
    recentRecords: arrayOfValue(isTimerSession),
    serverNowMs: isFiniteNumberValue,
  } satisfies Record<keyof TimerState, ResponseFieldCheck>,
}

const TIMER_RECORD_PAGE_CONTRACT: ResponseContract = {
  label: 'TimerRecordPage',
  fields: {
    hasMore: (value) => typeof value === 'boolean',
    items: arrayOfValue(isTimerSession),
    limit: isFiniteNumberValue,
    offset: isFiniteNumberValue,
    summary: (value) => isRecordValue(value)
      && ['cancelledCount', 'completedCount', 'countdownCount', 'countupCount', 'openEndedCount', 'totalDurationMs']
        .every((field) => isFiniteNumberValue((value as Record<string, unknown>)[field])),
    total: isFiniteNumberValue,
  } satisfies Record<keyof TimerRecordPage, ResponseFieldCheck>,
}

// 中文注释：响应校验注册表。渐进接入：先覆盖返回 AppData 的核心命令，避免一次性给全部命令建模。
const RESPONSE_CONTRACTS: Partial<Record<string, ResponseContract>> = {
  list_clipboard_collector_devices: { label: 'ClipboardCollectorDevices', fields: {
    protocolVersion: (value) => value === 1, scope: isStringValue, devices: arrayOfValue(isCollectorDevice),
  } },
  create_clipboard_collector_pairing: { label: 'ClipboardCollectorPairing', fields: {
    protocolVersion: (value) => value === 1, pairing: isCollectorPairing, pairingCode: (value) => typeof value === 'string' && Boolean(value),
  } },
  revoke_clipboard_collector_device: { label: 'ClipboardCollectorRevocation', fields: {
    revoked: (value) => value === true, device: isCollectorDevice,
  } },
  increment_action_counter: ACTION_COUNTER_STATE_CONTRACT,
  load_app_data: APP_DATA_CONTRACT,
  load_action_counter: ACTION_COUNTER_STATE_CONTRACT,
  load_app_resources: APP_DATA_RESOURCES_CONTRACT,
  get_material_detail: MATERIAL_DETAIL_CONTRACT,
  list_timer_records: TIMER_RECORD_PAGE_CONTRACT,
  load_timer_state: TIMER_STATE_CONTRACT,
  reset_action_counter: ACTION_COUNTER_STATE_CONTRACT,
  save_action_counter_config: ACTION_COUNTER_STATE_CONTRACT,
  initialize_database: APP_DATA_CONTRACT,
}

/**
 * 校验命令响应；命令未注册时原样返回。
 * 校验失败抛出带命令名、失败字段和请求 ID 的错误，便于区分“服务坏了”与“前端逻辑错了”。
 */
export function isAppDataResponse(value: unknown) {
  return findInvalidResponseField(APP_DATA_CONTRACT, value) === null
}

/** 从设置保存响应取出 AppData。invalidation 模式没有 data，返回 null。兼容旧的裸 AppData。 */
export function settingsSaveAppData(body: unknown): AppData | null {
  if (isAppDataResponse(body)) return body as AppData
  if (!isRecordValue(body)) return null
  const data = (body as { data?: unknown }).data
  return isAppDataResponse(data) ? data as AppData : null
}

export function validateCommandResponse<T>(command: string, body: unknown, requestIdValue = ''): T {
  const suffix = requestIdValue ? `（请求 ID：${requestIdValue}）` : ''
  if (command === 'save_app_settings') {
    if (isSettingsSaveResponse(body)) return body as T
    throw new Error(
      `服务响应格式异常：${command} 返回的 SettingsSave 缺少有效的 data 或 AppData 字段，请确认服务版本后重试${suffix}`,
    )
  }
  const contract = RESPONSE_CONTRACTS[command]
  if (!contract) return body as T
  const failedField = findInvalidResponseField(contract, body)
  if (failedField === null) return body as T
  throw new Error(
    `服务响应格式异常：${command} 返回的 ${contract.label} 缺少有效的 ${failedField} 字段，请确认服务版本后重试${suffix}`,
  )
}

function isSettingsSaveResponse(value: unknown) {
  if (isAppDataResponse(value)) return true
  if (!isRecordValue(value)) return false
  const record = value as Record<string, unknown>
  if (record.data !== undefined) return isAppDataResponse(record.data)
  return typeof record.message === 'string' || isRecordValue(record.response)
}

function findInvalidResponseField(contract: ResponseContract, body: unknown) {
  if (!isRecordValue(body)) return '(整体结构)'
  const record = body as Record<string, unknown>
  for (const [field, check] of Object.entries(contract.fields)) {
    if (!check(record[field])) return field
  }
  return null
}
