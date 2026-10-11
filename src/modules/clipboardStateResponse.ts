import { CLIPBOARD_PREFERENCE_LIMITS, CLIPBOARD_WRITE_PROTOCOL_VERSION, validateClipboardState } from '../../shared/clipboardCommandSchemas.mjs'

const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const integer = (value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
const strings = (value: unknown) => Array.isArray(value) && value.every((entry) => typeof entry === 'string')

/** 响应先验证再交给领域状态；只检查，不用规范化副本替换已接收的原始字节或草稿。 */
export function validateClipboardStateResponse(value: unknown, summaryOnly = false): void {
  const invalid = () => { throw new Error('剪贴板同步响应不完整或格式不正确，当前草稿已保留，请重试') }
  if (!object(value) || !integer(value.revision) || typeof value.scope !== 'string' || !value.scope.trim() || value.scope.length > 120) return invalid()
  if (summaryOnly) {
    if (!integer(value.pendingCount, 0, CLIPBOARD_PREFERENCE_LIMITS.maxRecords.max) || typeof value.captureEnabled !== 'boolean') return invalid()
    return
  }
  if (value.minWriteProtocolVersion !== undefined) {
    if (integer(value.minWriteProtocolVersion, CLIPBOARD_WRITE_PROTOCOL_VERSION + 1)) throw new Error('剪贴板工作区需要新版写入协议，请更新网页后重试，当前草稿已保留')
    if (!integer(value.minWriteProtocolVersion, 1, CLIPBOARD_WRITE_PROTOCOL_VERSION)) return invalid()
  }
  const { state, limits } = value
  if (typeof value.conflict !== 'boolean' || !object(limits)
    || !Object.entries(CLIPBOARD_PREFERENCE_LIMITS).every(([key, range]) => integer(limits[key], range.min, range.max))
    || !integer(limits.maxRecordBytes, CLIPBOARD_PREFERENCE_LIMITS.maxBytes.min, CLIPBOARD_PREFERENCE_LIMITS.maxBytes.max)
    || !object(state) || !Array.isArray(state.records) || !object(state.drafts) || !object(state.session) || !object(state.preferences)) return invalid()
  const { session, preferences } = state
  // 请求验证器有兼容默认值；响应必须真正提供 UI 随后直接读取的字段。
  if (!strings(session.selectedIds) || !strings(session.commonTags) || typeof session.open !== 'boolean'
    || !['preview', 'original', 'edit'].includes(String(session.activeTab))
    || session.targetGroupId !== null && !integer(session.targetGroupId, 1)
    || typeof preferences.captureEnabled !== 'boolean'
    || !['recentGroupId', 'lockedGroupId'].every((key) => preferences[key] === null || integer(preferences[key], 1))
    || !Object.entries(CLIPBOARD_PREFERENCE_LIMITS).every(([key, range]) => integer(preferences[key], range.min, range.max))) return invalid()
  if (!state.records.every((record) => object(record) && ['id', 'contentHash', 'capturedAt', 'title', 'plainText', 'text', 'sourceLabel'].every((key) => typeof record[key] === 'string')
    && Array.isArray(record.images) && ['pending', 'saved', 'duplicate', 'ignored'].includes(String(record.status))
    && (record.materialId === null || integer(record.materialId, 1)))
    || !Object.values(state.drafts).every((draft) => object(draft) && typeof draft.title === 'string' && typeof draft.text === 'string' && strings(draft.tags))) return invalid()
  try { validateClipboardState(state) } catch { return invalid() }
}